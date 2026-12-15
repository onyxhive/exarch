import type { Chat } from "@desktop/types";
import { ACTIVE_SECTION_IDS, emptyBoard, scopeKey, type Board, type Scope } from "./board";
import { isBoardSnapshot, savedBoard, withUpdateWhileAway, type BoardSnapshot } from "./boardCache";
import { cacheKeyOf, type HiveConnection } from "./connections";
import { forgetCached, forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import { RecentMap } from "./recentMap";

const KEPT_BOARDS = { maxEntries: 12, maxBytes: Infinity };
const snapshots = new RecentMap<BoardSnapshot>(KEPT_BOARDS);
const freshBoards = new Set<string>();
const heldBoards = new Map<string, number>();

forgetMemoryWithHive((isForgotten) => {
  snapshots.forget(isForgotten);
  [...freshBoards].filter(isForgotten).forEach((key) => freshBoards.delete(key));
});

export class BoardShelf {
  private readonly cacheKey: string;
  private readonly memoryPrefix: string;

  constructor({ client, connectionId }: Pick<HiveConnection, "client" | "connectionId">) {
    this.cacheKey = cacheKeyOf(client);
    this.memoryPrefix = `${this.cacheKey}\n${connectionId}\n`;
  }

  snapshot(scope: Scope): BoardSnapshot {
    const kept = snapshots.get(this.memoryKey(scope));
    const saved = kept ?? readCached(this.snapshotKey(scope), isBoardSnapshot);
    return saved ?? { board: emptyBoard(scope), syncedAt: null };
  }

  keep(snapshot: BoardSnapshot): void {
    snapshots.keep({ key: this.memoryKey(snapshot.board.scope), value: snapshot, bytes: 0 });
  }

  save(snapshot: BoardSnapshot): void {
    const saved: BoardSnapshot = { board: savedBoard(snapshot.board), syncedAt: snapshot.syncedAt };
    writeCached(this.snapshotKey(snapshot.board.scope), JSON.stringify(saved));
  }

  forget(scope: Scope): void {
    const forgotten = this.memoryKey(scope);
    snapshots.forget((key) => key === forgotten);
    forgetCached(this.snapshotKey(scope));
  }

  updateKept(chat: Chat): void {
    snapshots.replaceEach((snapshot, key) =>
      key.startsWith(this.memoryPrefix) ? { ...snapshot, board: withUpdateWhileAway(snapshot.board, chat) } : snapshot,
    );
  }

  hold(scope: Scope): () => void {
    const key = this.memoryKey(scope);
    heldBoards.set(key, (heldBoards.get(key) ?? 0) + 1);
    return () => heldBoards.set(key, (heldBoards.get(key) ?? 1) - 1);
  }

  isHeld(scope: Scope): boolean {
    return (heldBoards.get(this.memoryKey(scope)) ?? 0) > 0;
  }

  isFresh(scope: Scope): boolean {
    return freshBoards.has(this.memoryKey(scope));
  }

  isShowingSaved(board: Board): boolean {
    const hasSessions = ACTIVE_SECTION_IDS.every((id) => board.sections[id].isLoaded);
    return hasSessions && !this.isFresh(board.scope);
  }

  markFresh(scope: Scope): void {
    freshBoards.add(this.memoryKey(scope));
  }

  markAllOld(): void {
    [...freshBoards].filter((key) => key.startsWith(this.memoryPrefix)).forEach((key) => freshBoards.delete(key));
  }

  private memoryKey(scope: Scope): string {
    return `${this.memoryPrefix}${scopeKey(scope)}`;
  }

  private snapshotKey(scope: Scope): string {
    return `${this.cacheKey}:board:${scopeKey(scope)}`;
  }
}
