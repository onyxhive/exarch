import { useEffect, useRef } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat } from "@desktop/types";
import type { Scope } from "./board";
import { preparationDelay, preparedSnapshot, workspacesToPrepare } from "./boardPreparation";
import { BoardShelf } from "./boardShelf";
import { openConnection, type HiveConnection } from "./connections";
import { runWhenIdleAfter } from "./idle";
import type { Place } from "./lastPlace";
import { useSavedHives } from "./savedHives";
import { loadWorkspaces } from "./workspaceList";

interface BoardKeeper {
  readonly prepareAround: (workspaceId: string | null) => void;
  readonly stop: () => void;
}

const AFTER_SWITCH_MS = 300;

async function prepareBoard({ client }: HiveConnection, shelf: BoardShelf, scope: Scope): Promise<void> {
  if (shelf.isHeld(scope) || shelf.isFresh(scope)) return;
  const liveMeanwhile: Chat[] = [];
  const stopListening = client.on(CHAT_UPDATED, (chat) => liveMeanwhile.push(chat as Chat));
  try {
    const snapshot = await preparedSnapshot(client, shelf.snapshot(scope), liveMeanwhile);
    if (shelf.isHeld(scope)) return;
    shelf.keep(snapshot);
    shelf.save(snapshot);
    shelf.markFresh(scope);
  } finally {
    stopListening();
  }
}

function keepBoardsReady(connection: HiveConnection): BoardKeeper {
  const { client } = connection;
  const shelf = new BoardShelf(connection);
  let openId: string | null = null;
  let stopWaiting = () => {};
  let preparedAt: number | null = null;
  let runs = 0;

  async function prepareBoards() {
    runs += 1;
    const run = runs;
    const workspaces = await loadWorkspaces(connection);
    const workspaceIds = workspaces.map(({ id }) => id);
    for (const workspaceId of workspacesToPrepare(workspaceIds, openId)) {
      if (run !== runs) return;
      await prepareBoard(connection, shelf, { workspaceId, projectId: null });
    }
  }

  function prepare() {
    preparedAt = Date.now();
    void prepareBoards().catch(() => undefined);
  }

  function prepareWhenOnline() {
    stopWaiting();
    if (client.currentStatus() !== "online") return shelf.markAllOld();
    stopWaiting = runWhenIdleAfter(preparationDelay(preparedAt, Date.now()), prepare);
  }

  function prepareAround(workspaceId: string | null) {
    if (workspaceId === openId) return;
    openId = workspaceId;
    if (preparedAt === null || client.currentStatus() !== "online") return;
    stopWaiting();
    stopWaiting = runWhenIdleAfter(AFTER_SWITCH_MS, prepare);
  }

  const stopUpdates = client.on(CHAT_UPDATED, (chat) => shelf.updateKept(chat as Chat));
  const stopStatus = client.onStatusChange(prepareWhenOnline);
  prepareWhenOnline();
  return {
    prepareAround,
    stop: () => {
      runs += 1;
      stopWaiting();
      stopUpdates();
      stopStatus();
    },
  };
}

export function usePreparedBoards(place: Place | null): void {
  const hives = useSavedHives();
  const keepers = useRef<ReadonlyMap<string, BoardKeeper>>(new Map());
  const openHiveId = place?.hiveId ?? null;
  const openWorkspaceId = place?.workspaceId ?? null;

  useEffect(() => {
    const started = new Map(hives.map((hive) => [hive.id, keepBoardsReady(openConnection(hive))]));
    keepers.current = started;
    return () => started.forEach(({ stop }) => stop());
  }, [hives]);

  useEffect(() => {
    if (openHiveId !== null) keepers.current.get(openHiveId)?.prepareAround(openWorkspaceId);
  }, [hives, openHiveId, openWorkspaceId]);
}
