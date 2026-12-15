import { useEffect } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat } from "@desktop/types";
import type { Scope } from "./board";
import { preparationDelay, preparedSnapshot } from "./boardPreparation";
import { BoardShelf } from "./boardShelf";
import { openConnection, type HiveConnection } from "./connections";
import { runWhenIdle } from "./idle";
import { useSavedHives } from "./savedHives";
import { loadWorkspaces } from "./workspaceList";

const PREPARED_PER_MACHINE = 4;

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

async function prepareBoards(connection: HiveConnection, shelf: BoardShelf): Promise<void> {
  const workspaces = await loadWorkspaces(connection);
  for (const { id } of workspaces.slice(0, PREPARED_PER_MACHINE)) {
    await prepareBoard(connection, shelf, { workspaceId: id, projectId: null });
  }
}

function keepBoardsReady(connection: HiveConnection): () => void {
  const { client } = connection;
  const shelf = new BoardShelf(connection);
  let stopWaiting = () => {};
  let preparedAt: number | null = null;

  function prepare() {
    preparedAt = Date.now();
    void prepareBoards(connection, shelf).catch(() => undefined);
  }

  function prepareWhenOnline() {
    stopWaiting();
    if (client.currentStatus() !== "online") return shelf.markAllOld();
    const waiting = setTimeout(() => {
      stopWaiting = runWhenIdle([prepare]);
    }, preparationDelay(preparedAt, Date.now()));
    stopWaiting = () => clearTimeout(waiting);
  }

  const stopUpdates = client.on(CHAT_UPDATED, (chat) => shelf.updateKept(chat as Chat));
  const stopStatus = client.onStatusChange(prepareWhenOnline);
  prepareWhenOnline();
  return () => {
    stopWaiting();
    stopUpdates();
    stopStatus();
  };
}

export function usePreparedBoards(): void {
  const hives = useSavedHives();

  useEffect(() => {
    const stops = hives.map((hive) => keepBoardsReady(openConnection(hive)));
    return () => stops.forEach((stop) => stop());
  }, [hives]);
}
