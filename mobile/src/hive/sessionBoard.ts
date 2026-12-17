import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat } from "@desktop/types";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import type { HiveClient } from "./client";
import {
  FINISHED_PAGE_LIMIT,
  FINISHED_SECTION_IDS,
  hasMorePages,
  isInScope,
  isKnownChat,
  LiveDuringLoads,
  statesOf,
  withChatUpdate,
  withCollapsedSectionsForgotten,
  withCounts,
  withExpanded,
  withFirstPage,
  withPageAppended,
  withSectionLoaded,
  type Board,
  type Scope,
  type SectionId,
} from "./board";
import { hasActiveSectionsInSync, unloadedExpandedSections, withChanges, type BoardSnapshot } from "./boardCache";
import { changedChats, chatsPage, countsIn, everyChatIn } from "./boardCalls";
import { BoardShelf } from "./boardShelf";
import { errorMessage, useHiveEvent, useHiveStatus } from "./connections";
import { useStateHeldWhileAsleep } from "./heldWhileAsleep";
import { TIMEOUT_FLUSH_TIMER } from "./liveBatch";
import { persistLater } from "./persistLater";

const BOARD_SAVE_DELAY_MS = 2000;

export function useSessionBoard(connectionId: string, client: HiveClient, scope: Scope) {
  const status = useHiveStatus(client);
  const [shelf] = useState(() => new BoardShelf({ client, connectionId }));
  const [initial] = useState(() => shelf.snapshot(scope));
  const [board, setBoard] = useStateHeldWhileAsleep(initial.board);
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
  useEffect(() => shelf.hold(scope), [shelf, scope]);

  const show = useCallback(
    (next: Board) => {
      boardRef.current = next;
      const snapshot = { board: next, syncedAt: syncedAtRef.current };
      shelf.keep(snapshot);
      saver.push(snapshot);
      setBoard(next);
    },
    [shelf, saver, setBoard],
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
        () => chatsPage(client, { scope, states: statesOf(id), cursor, limit: FINISHED_PAGE_LIMIT }),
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

  useEffect(() => {
    if (status === "online") void catchUp();
  }, [status, catchUp]);

  useHiveEvent<Chat>(client, CHAT_UPDATED, (chat) => {
    const isNewToBoard = !isKnownChat(boardRef.current, chat.id);
    live.note(chat);
    apply((current) => withChatUpdate(current, chat));
    if (isNewToBoard && isInScope(chat, boardRef.current.scope)) void refreshCounts();
  });

  useHiveEvent(client, WORKSPACES_UPDATED, () => {
    if (status === "online") void reload();
  });

  function toggleSection(id: SectionId) {
    const section = boardRef.current.sections[id];
    apply((current) => withExpanded(current, id, !section.isExpanded));
    if (!section.isExpanded && !section.isLoaded) void loadPage(id, null);
  }

  function loadMore(id: SectionId) {
    const section = boardRef.current.sections[id];
    if (section.isExpanded && hasMorePages(section)) void loadPage(id, section.nextCursor);
  }

  return { board, fetchingSections, error, isShowingSaved, toggleSection, loadMore };
}
