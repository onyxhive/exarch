import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import type { HiveClient } from "./client";
import {
  ACTIVE_SECTION_IDS,
  emptyBoard,
  EVERYWHERE,
  FINISHED_PAGE_LIMIT,
  FINISHED_SECTION_IDS,
  hasMorePages,
  isInScope,
  isKnownChat,
  LiveDuringLoads,
  scopeArgs,
  scopeKey,
  statesOf,
  withChatUpdate,
  withCollapsedSectionsForgotten,
  withCounts,
  withExpanded,
  withFirstPage,
  withPageAppended,
  withSectionLoaded,
  type Board,
  type ChatCounts,
  type ChatPage,
  type Scope,
  type SectionId,
} from "./board";
import {
  CHANGED_CHATS_COMMAND,
  hasActiveSectionsInSync,
  isBoardSnapshot,
  savedBoard,
  UNKNOWN_CHANGES,
  unloadedExpandedSections,
  withChanges,
  type BoardSnapshot,
  type ChatChanges,
} from "./boardCache";
import { cacheKeyOf, errorMessage, useHiveEvent, useHiveStatus } from "./connections";
import { readCached, writeCached } from "./deviceCache";
import { lacksCommand } from "./historyPages";
import { TIMEOUT_FLUSH_TIMER } from "./liveBatch";
import { persistLater } from "./persistLater";

const ACTIVE_PAGE_LIMIT = 100;
const BOARD_SAVE_DELAY_MS = 2000;

const snapshotsByConnectionScope = new Map<string, BoardSnapshot>();
const freshConnectionScopes = new Set<string>();
const scopesByConnection = new Map<string, Scope>();
const workspacesByConnection = new Map<string, Workspace[]>();

function isScope(value: unknown): value is Scope {
  if (typeof value !== "object" || value === null) return false;
  const { workspaceId, projectId } = value as Record<string, unknown>;
  return [workspaceId, projectId].every((id) => id === null || typeof id === "string");
}

function isWorkspaceList(value: unknown): value is Workspace[] {
  return Array.isArray(value);
}

function workspacesKey(cacheKey: string): string {
  return `${cacheKey}:workspaces`;
}

class BoardShelf {
  private readonly connectionId: string;
  private readonly cacheKey: string;

  constructor(connectionId: string, cacheKey: string) {
    this.connectionId = connectionId;
    this.cacheKey = cacheKey;
  }

  savedScope(): Scope {
    return scopesByConnection.get(this.connectionId) ?? readCached(this.scopeKey(), isScope) ?? EVERYWHERE;
  }

  rememberScope(scope: Scope): void {
    scopesByConnection.set(this.connectionId, scope);
    writeCached(this.scopeKey(), JSON.stringify(scope));
  }

  snapshot(scope: Scope): BoardSnapshot {
    const kept = snapshotsByConnectionScope.get(this.memoryKey(scope));
    const saved = kept ?? readCached(this.snapshotKey(scope), isBoardSnapshot);
    return saved ?? { board: emptyBoard(scope), syncedAt: null };
  }

  keep(snapshot: BoardSnapshot): void {
    snapshotsByConnectionScope.set(this.memoryKey(snapshot.board.scope), snapshot);
  }

  save(snapshot: BoardSnapshot): void {
    const saved: BoardSnapshot = { board: savedBoard(snapshot.board), syncedAt: snapshot.syncedAt };
    writeCached(this.snapshotKey(snapshot.board.scope), JSON.stringify(saved));
  }

  isShowingSaved(board: Board): boolean {
    const hasSessions = ACTIVE_SECTION_IDS.every((id) => board.sections[id].isLoaded);
    return hasSessions && !freshConnectionScopes.has(this.memoryKey(board.scope));
  }

  markFresh(scope: Scope): void {
    freshConnectionScopes.add(this.memoryKey(scope));
  }

  private memoryKey(scope: Scope): string {
    return `${this.connectionId}\n${scopeKey(scope)}`;
  }

  private snapshotKey(scope: Scope): string {
    return `${this.cacheKey}:board:${scopeKey(scope)}`;
  }

  private scopeKey(): string {
    return `${this.cacheKey}:scope`;
  }
}

function chatsPage(client: HiveClient, scope: Scope, states: TaskStatus[], cursor: string | null, limit: number) {
  return client.call<ChatPage>("list_chats_page", { ...scopeArgs(scope), states, cursor, limit });
}

async function everyChatIn(client: HiveClient, scope: Scope, states: TaskStatus[]): Promise<ChatPage> {
  const chats: Chat[] = [];
  let cursor: string | null = null;
  do {
    const page: ChatPage = await chatsPage(client, scope, states, cursor, ACTIVE_PAGE_LIMIT);
    chats.push(...page.chats);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return { chats, nextCursor: null };
}

function countsIn(client: HiveClient, scope: Scope): Promise<ChatCounts> {
  return client.call<ChatCounts>("chat_counts", scopeArgs(scope));
}

async function changedChats(client: HiveClient, scope: Scope, since: number): Promise<ChatChanges> {
  try {
    return await client.call<ChatChanges>(CHANGED_CHATS_COMMAND, { ...scopeArgs(scope), since });
  } catch (failure) {
    if (!lacksCommand(failure)) throw failure;
    return UNKNOWN_CHANGES;
  }
}

export function useWorkspaces(connectionId: string, client: HiveClient) {
  const status = useHiveStatus(client);
  const cacheKey = cacheKeyOf(client);
  const [workspaces, setWorkspaces] = useState(
    () => workspacesByConnection.get(connectionId) ?? readCached(workspacesKey(cacheKey), isWorkspaceList),
  );
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useHiveEvent(client, WORKSPACES_UPDATED, () => setRevision((current) => current + 1));

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    client.call<Workspace[]>("list_workspaces").then(
      (listed) => {
        if (!isCurrent) return;
        workspacesByConnection.set(connectionId, listed);
        writeCached(workspacesKey(cacheKey), JSON.stringify(listed));
        setWorkspaces(listed);
        setError(null);
      },
      (failure) => isCurrent && setError(errorMessage(failure)),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, connectionId, cacheKey, status, revision]);

  return { workspaces, error };
}

export function useSessionBoard(connectionId: string, client: HiveClient) {
  const status = useHiveStatus(client);
  const [shelf] = useState(() => new BoardShelf(connectionId, cacheKeyOf(client)));
  const [initial] = useState(() => shelf.snapshot(shelf.savedScope()));
  const [board, setBoard] = useState(initial.board);
  const [isShowingSaved, setIsShowingSaved] = useState(() => shelf.isShowingSaved(initial.board));
  const [fetchingSections, setFetchingSections] = useState<ReadonlySet<SectionId>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const boardRef = useRef(initial.board);
  const syncedAtRef = useRef(initial.syncedAt);
  const epochRef = useRef(0);
  const pagesInFlight = useRef(new Set<SectionId>());
  const [live] = useState(() => new LiveDuringLoads());
  const [saver] = useState(() =>
    persistLater<BoardSnapshot>({
      write: (snapshot) => shelf.save(snapshot),
      delayMs: BOARD_SAVE_DELAY_MS,
      timer: TIMEOUT_FLUSH_TIMER,
    }),
  );

  useEffect(() => () => saver.flush(), [saver]);

  const show = useCallback(
    (next: Board) => {
      boardRef.current = next;
      const snapshot = { board: next, syncedAt: syncedAtRef.current };
      shelf.keep(snapshot);
      saver.push(snapshot);
      setBoard(next);
    },
    [shelf, saver],
  );

  const apply = useCallback((change: (current: Board) => Board) => show(change(boardRef.current)), [show]);

  const settleLoad = useCallback(
    async <T>(request: () => Promise<T>, settle: (current: Board, result: T) => Board): Promise<T | null> => {
      const epoch = epochRef.current;
      live.begin();
      try {
        const result = await request();
        if (epoch !== epochRef.current) return null;
        apply((current) => live.replayedOnto(settle(current, result)));
        return result;
      } catch (failure) {
        if (epoch === epochRef.current) setError(errorMessage(failure));
        return null;
      } finally {
        live.end();
      }
    },
    [apply, live],
  );

  const markFetching = useCallback((id: SectionId, isFetching: boolean) => {
    if (isFetching) pagesInFlight.current.add(id);
    else pagesInFlight.current.delete(id);
    setFetchingSections(new Set(pagesInFlight.current));
  }, []);

  const loadPage = useCallback(
    async (id: SectionId, cursor: string | null) => {
      if (pagesInFlight.current.has(id)) return;
      const epoch = epochRef.current;
      const scope = boardRef.current.scope;
      const settle = cursor === null ? withFirstPage : withPageAppended;
      markFetching(id, true);
      await settleLoad(
        () => chatsPage(client, scope, statesOf(id), cursor, FINISHED_PAGE_LIMIT),
        (current, page) => settle(current, id, page),
      );
      if (epoch === epochRef.current) markFetching(id, false);
    },
    [client, markFetching, settleLoad],
  );

  const loadFirstPages = useCallback(
    (ids: readonly SectionId[]) => ids.forEach((id) => void loadPage(id, null)),
    [loadPage],
  );

  const refreshCounts = useCallback(
    () => settleLoad(() => countsIn(client, boardRef.current.scope), withCounts),
    [client, settleLoad],
  );

  const loadActive = useCallback(
    (id: SectionId) => {
      const scope = boardRef.current.scope;
      return settleLoad(
        () => everyChatIn(client, scope, statesOf(id)),
        (current, page) => withSectionLoaded(current, id, page),
      );
    },
    [client, settleLoad],
  );

  const loadChanges = useCallback(() => {
    const scope = boardRef.current.scope;
    const since = syncedAtRef.current ?? 0;
    return settleLoad(
      () => Promise.all([changedChats(client, scope, since), countsIn(client, scope)]),
      (current, [changes, counts]) => withCounts(withChanges(current, changes.chats), counts),
    );
  }, [client, settleLoad]);

  const startOver = useCallback(() => {
    epochRef.current += 1;
    pagesInFlight.current.clear();
    setFetchingSections(new Set());
    setError(null);
  }, []);

  const reloadSections = useCallback(async () => {
    const epoch = epochRef.current;
    apply(withCollapsedSectionsForgotten);
    void refreshCounts();
    const waiting = await loadActive("waiting");
    if (epoch !== epochRef.current) return false;
    const running = await loadActive("running");
    if (epoch !== epochRef.current) return false;
    loadFirstPages(FINISHED_SECTION_IDS.filter((id) => boardRef.current.sections[id].isExpanded));
    return waiting !== null && running !== null;
  }, [apply, loadActive, loadFirstPages, refreshCounts]);

  const markSynced = useCallback(
    (asOf: number | null) => {
      syncedAtRef.current = asOf;
      shelf.markFresh(boardRef.current.scope);
      setIsShowingSaved(false);
      show(boardRef.current);
    },
    [shelf, show],
  );

  const catchUp = useCallback(async () => {
    startOver();
    const epoch = epochRef.current;
    const loaded = await loadChanges();
    if (!loaded || epoch !== epochRef.current) return;
    const [changes] = loaded;
    const isCaughtUp = changes.isComplete && hasActiveSectionsInSync(boardRef.current);
    if (isCaughtUp) loadFirstPages(unloadedExpandedSections(boardRef.current));
    const isFresh = isCaughtUp || (await reloadSections());
    if (isFresh && epoch === epochRef.current) markSynced(changes.asOf);
  }, [loadChanges, loadFirstPages, markSynced, reloadSections, startOver]);

  const reload = useCallback(async () => {
    startOver();
    await reloadSections();
  }, [reloadSections, startOver]);

  const currentScopeKey = scopeKey(board.scope);
  useEffect(() => {
    if (status === "online") void catchUp();
  }, [status, currentScopeKey, catchUp]);

  useHiveEvent<Chat>(client, CHAT_UPDATED, (chat) => {
    const isNewToBoard = !isKnownChat(boardRef.current, chat.id);
    live.note(chat);
    apply((current) => withChatUpdate(current, chat));
    if (isNewToBoard && isInScope(chat, boardRef.current.scope)) void refreshCounts();
  });

  useHiveEvent(client, WORKSPACES_UPDATED, () => {
    if (status === "online") void reload();
  });

  const changeScope = useCallback(
    (scope: Scope) => {
      if (scopeKey(scope) === scopeKey(boardRef.current.scope)) return;
      epochRef.current += 1;
      saver.flush();
      shelf.rememberScope(scope);
      const snapshot = shelf.snapshot(scope);
      syncedAtRef.current = snapshot.syncedAt;
      setIsShowingSaved(shelf.isShowingSaved(snapshot.board));
      show(snapshot.board);
    },
    [saver, shelf, show],
  );

  function toggleSection(id: SectionId) {
    const section = boardRef.current.sections[id];
    apply((current) => withExpanded(current, id, !section.isExpanded));
    if (!section.isExpanded && !section.isLoaded) void loadPage(id, null);
  }

  function loadMore(id: SectionId) {
    const section = boardRef.current.sections[id];
    if (section.isExpanded && hasMorePages(section)) void loadPage(id, section.nextCursor);
  }

  return { board, fetchingSections, error, isShowingSaved, changeScope, toggleSection, loadMore };
}
