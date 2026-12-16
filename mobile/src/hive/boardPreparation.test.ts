import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus } from "@desktop/types";
import { emptyBoard, type ChatCounts } from "./board.ts";
import { withUpdateWhileAway, type BoardSnapshot } from "./boardCache.ts";
import { preparationDelay, preparedSnapshot, workspacesToPrepare } from "./boardPreparation.ts";
import type { ChatCaller } from "./singleChat.ts";

const SCOPE = { workspaceId: "w", projectId: null };
const NEVER_SAVED: BoardSnapshot = { board: emptyBoard(SCOPE), syncedAt: null };

function chat(id: string, state: TaskStatus, updatedAt = 1): Chat {
  return { id, state, title: id, workspaceId: "w", projectId: "p", updatedAt, lastUserMessageAt: updatedAt } as Chat;
}

class FakeMachine implements ChatCaller {
  readonly calls: string[] = [];
  readonly chats: Chat[];
  changed: Chat[] = [];

  constructor(chats: Chat[]) {
    this.chats = chats;
  }

  async call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
    this.calls.push(cmd);
    return this.answer(cmd, args) as T;
  }

  private answer(cmd: string, args: Record<string, unknown>): unknown {
    if (cmd === "list_chats_changed") return { chats: this.changed, asOf: 50, isComplete: args.since !== 0 };
    if (cmd === "chat_counts") return this.counts();
    const states = args.states as TaskStatus[];
    return { chats: this.chats.filter(({ state }) => states.includes(state)), nextCursor: null };
  }

  private counts(): Partial<ChatCounts> {
    const counts: Partial<ChatCounts> = {};
    this.chats.forEach(({ state }) => (counts[state] = (counts[state] ?? 0) + 1));
    return counts;
  }
}

function idsIn({ board }: BoardSnapshot): string[] {
  return Object.values(board.sections).flatMap(({ chats }) => chats.map(({ id }) => id));
}

test("a board seen for the first time is loaded whole, finished chats included", async () => {
  const machine = new FakeMachine([chat("asks", "question"), chat("works", "running"), chat("closed", "done")]);
  const prepared = await preparedSnapshot(machine, NEVER_SAVED, []);
  assert.deepEqual(idsIn(prepared), ["asks", "works", "closed"]);
  assert.equal(prepared.board.sections.done.isExpanded, true);
  assert.equal(prepared.syncedAt, 50);
});

test("a board that is already saved asks only for what changed", async () => {
  const machine = new FakeMachine([chat("asks", "question"), chat("closed", "done")]);
  const saved = await preparedSnapshot(machine, NEVER_SAVED, []);
  machine.calls.length = 0;
  machine.changed = [chat("asks", "question", 9)];
  const prepared = await preparedSnapshot(machine, saved, []);
  assert.deepEqual(machine.calls, ["list_chats_changed", "chat_counts"]);
  assert.equal(prepared.board.sections.waiting.chats[0].updatedAt, 9);
});

test("a chat that changes while the board loads ends in its new section", async () => {
  const machine = new FakeMachine([chat("works", "running")]);
  const prepared = await preparedSnapshot(machine, NEVER_SAVED, [chat("works", "review", 2)]);
  assert.deepEqual(prepared.board.sections.running.chats, []);
  assert.deepEqual(prepared.board.sections.waiting.chats.map(({ id }) => id), ["works"]);
});

test("a live change to a board out of sight moves the chat but never invents a count", async () => {
  const machine = new FakeMachine([chat("works", "running")]);
  const { board } = await preparedSnapshot(machine, NEVER_SAVED, []);
  const moved = withUpdateWhileAway(board, chat("works", "review", 2));
  assert.deepEqual([moved.counts.running, moved.counts.review], [0, 1]);
  const added = withUpdateWhileAway(board, chat("unknown", "review", 2));
  assert.equal(added.counts.review, 0);
  assert.equal(withUpdateWhileAway(board, { ...chat("far", "review"), workspaceId: "other" }), board);
});

test("boards are prepared soon after a long break but not again on every short reconnect", () => {
  const preparedAt = 1_000_000;
  const afterShortBreak = preparationDelay(preparedAt, preparedAt + 10_000);
  const afterLongBreak = preparationDelay(preparedAt, preparedAt + 3_600_000);
  assert.equal(afterShortBreak, 50_000);
  assert.equal(afterLongBreak, preparationDelay(null, preparedAt));
});

test("the workspaces a swipe can reach first are prepared first", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  assert.deepEqual(workspacesToPrepare(ids, "e"), ["e", "d", "f", "c", "g"]);
  assert.deepEqual(workspacesToPrepare(ids, "g"), ["g", "f", "e", "d", "c"]);
});

test("a machine that is not open prepares its first workspaces", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(workspacesToPrepare(ids, null), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(workspacesToPrepare(ids, "gone"), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(workspacesToPrepare([], "a"), []);
});
