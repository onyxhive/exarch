import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import type { HiveClient } from "./client";
import {
  emptyBoard,
  EVERYWHERE,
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
import { errorMessage, useHiveEvent, useHiveStatus } from "./connections";

const ACTIVE_PAGE_LIMIT = 100;
const FINISHED_PAGE_LIMIT = 30;

const boardsByConnectionScope = new Map<string, Board>();
const scopesByConnection = new Map<string, Scope>();
const workspacesByConnection = new Map<string, Workspace[]>();

function cacheKey(connectionId: string, scope: Scope): string {
  return `${connectionId}\n${scopeKey(scope)}`;
}

function cachedBoard(connectionId: string, scope: Scope): Board {
  return boardsByConnectionScope.get(cacheKey(connectionId, scope)) ?? emptyBoard(scope);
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

export function useWorkspaces(connectionId: string, client: HiveClient) {
  const status = useHiveStatus(client);
  const [workspaces, setWorkspaces] = useState(() => workspacesByConnection.get(connectionId) ?? null);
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
        setWorkspaces(listed);
        setError(null);
      },
      (failure) => isCurrent && setError(errorMessage(failure)),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, connectionId, status, revision]);

  return { workspaces, error };
}

export function useSessionBoard(connectionId: string, client: HiveClient) {
  const status = useHiveStatus(client);
  const [board, setBoard] = useState(() =>
    cachedBoard(connectionId, scopesByConnection.get(connectionId) ?? EVERYWHERE),
  );
  const [fetchingSections, setFetchingSections] = useState<ReadonlySet<SectionId>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const boardRef = useRef(board);
  const epochRef = useRef(0);
  const pagesInFlight = useRef(new Set<SectionId>());
  const [live] = useState(() => new LiveDuringLoads());

  const show = useCallback(
    (next: Board) => {
      boardRef.current = next;
      boardsByConnectionScope.set(cacheKey(connectionId, next.scope), next);
      setBoard(next);
    },
    [connectionId],
  );

  const apply = useCallback((change: (current: Board) => Board) => show(change(boardRef.current)), [show]);

  const settleLoad = useCallback(
    async <T>(request: () => Promise<T>, settle: (current: Board, result: T) => Board) => {
      const epoch = epochRef.current;
      live.begin();
      try {
        const result = await request();
        if (epoch === epochRef.current) apply((current) => live.replayedOnto(settle(current, result)));
      } catch (failure) {
        if (epoch === epochRef.current) setError(errorMessage(failure));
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

  const refreshCounts = useCallback(() => {
    const scope = boardRef.current.scope;
    return settleLoad(() => client.call<ChatCounts>("chat_counts", scopeArgs(scope)), withCounts);
  }, [client, settleLoad]);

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

  const reload = useCallback(async () => {
    epochRef.current += 1;
    const epoch = epochRef.current;
    pagesInFlight.current.clear();
    setFetchingSections(new Set());
    setError(null);
    apply(withCollapsedSectionsForgotten);
    void refreshCounts();
    await loadActive("waiting");
    if (epoch !== epochRef.current) return;
    await loadActive("running");
    if (epoch !== epochRef.current) return;
    FINISHED_SECTION_IDS.filter((id) => boardRef.current.sections[id].isExpanded).forEach((id) => {
      void loadPage(id, null);
    });
  }, [apply, loadActive, loadPage, refreshCounts]);

  const currentScopeKey = scopeKey(board.scope);
  useEffect(() => {
    if (status === "online") void reload();
  }, [status, currentScopeKey, reload]);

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
      scopesByConnection.set(connectionId, scope);
      show(cachedBoard(connectionId, scope));
    },
    [connectionId, show],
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

  return { board, fetchingSections, error, changeScope, toggleSection, loadMore };
}
