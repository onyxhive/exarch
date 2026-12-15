import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus } from "@desktop/types";
import { emptyBoard, EVERYWHERE, withChatUpdate, withCounts, withSectionLoaded, type Board } from "./board.ts";
import { FULL_HOME, homeRows, homeSections, StableHomeRows, type HomeView } from "./homeSections.ts";

function chat(id: string, state: TaskStatus, at: number): Chat {
  return { id, state, title: id, workspaceId: "w", projectId: "p", lastUserMessageAt: at, updatedAt: at } as Chat;
}

function boardWith(chats: Chat[]): Board {
  const loaded = (["waiting", "running", "failed", "done"] as const).reduce(
    (board, id) => withSectionLoaded(board, id, { chats: [], nextCursor: null }),
    emptyBoard(EVERYWHERE),
  );
  return chats.reduce(withChatUpdate, loaded);
}

const BOARD = boardWith([
  chat("finished", "review", 9),
  chat("asks", "question", 2),
  chat("needs-ok", "permission", 5),
  chat("works", "running", 1),
  chat("closed", "done", 1),
]);

test("blocked chats come before finished ones in Needs you", () => {
  const [needsYou] = homeSections(BOARD);
  assert.equal(needsYou.title, "Needs you");
  assert.equal(needsYou.count, 3);
  assert.deepEqual(
    needsYou.chats.map((entry) => entry.id),
    ["needs-ok", "asks", "finished"],
  );
});

test("sections without chats are left out", () => {
  assert.deepEqual(
    homeSections(BOARD).map((section) => section.id),
    ["waiting", "running", "done"],
  );
});

function keysOf(board: Board, view: Partial<HomeView> = {}): string[] {
  return homeRows(homeSections(board), { ...FULL_HOME, ...view }).map((row) => row.key);
}

function finished(count: number): Chat[] {
  return Array.from({ length: count }, (_, index) => chat(`r${index}`, "review", 100 - index));
}

test("blocked chats are one stack above the finished ones", () => {
  assert.deepEqual(keysOf(BOARD), [
    "heading:waiting",
    "requests",
    "gap",
    "finished",
    "heading:running",
    "works",
    "heading:done",
    "closed",
  ]);
});

test("a skipped request moves behind the others", () => {
  const rows = homeRows(homeSections(BOARD), { ...FULL_HOME, skips: new Map([["needs-ok", 1]]) });
  const stack = rows.find((row) => row.kind === "requests");
  assert.deepEqual(stack?.kind === "requests" && stack.chats.map((entry) => entry.id), ["asks", "needs-ok"]);
  const heading = rows[0];
  assert.equal(heading.kind === "heading" && heading.skippable?.id, "asks");
});

test("a long section is cut until it is shown in full", () => {
  const board = boardWith(finished(7));
  assert.deepEqual(keysOf(board).slice(-2), ["r4", "more:waiting"]);
  assert.deepEqual(keysOf(board, { shownInFull: new Set(["waiting"] as const) }).slice(-2), ["r5", "r6"]);
});

test("a section with more pages on the machine offers the rest", () => {
  const board = withSectionLoaded(BOARD, "done", { chats: [chat("closed", "done", 1)], nextCursor: "next" });
  assert.equal(keysOf(board).at(-1), "more:done");
  assert.equal(keysOf(board, { filter: "done" }).at(-1), "closed");
});

test("a counted section without loaded chats shows that it is pending", () => {
  const board = withCounts(emptyBoard(EVERYWHERE), { permission: 0, question: 0, review: 0, running: 0, failed: 2, done: 0 });
  assert.deepEqual(keysOf(board), ["heading:failed", "pending:failed"]);
});

test("a filter keeps one section in full without its heading", () => {
  assert.deepEqual(keysOf(BOARD, { filter: "running" }), ["works"]);
  assert.deepEqual(keysOf(boardWith(finished(7)), { filter: "waiting" }).length, 7);
});

test("filtered requests become a list with one open card", () => {
  const openIn = (openRequest: string | null) =>
    homeRows(homeSections(BOARD), { ...FULL_HOME, filter: "waiting", openRequest })
      .filter((row) => row.kind === "request" && row.isOpen)
      .map((row) => row.key);
  assert.deepEqual(openIn("first"), ["request:needs-ok"]);
  assert.deepEqual(openIn("asks"), ["request:asks"]);
  assert.deepEqual(openIn(null), []);
});

test("one changed chat gives one new row, the others stay the same object", () => {
  const stable = new StableHomeRows();
  const before = stable.rowsFor(homeSections(BOARD), FULL_HOME);
  const after = stable.rowsFor(homeSections(withChatUpdate(BOARD, chat("works", "running", 2))), FULL_HOME);
  assert.deepEqual(
    after.filter((row, index) => row !== before[index]).map((row) => row.key),
    ["works"],
  );
});

test("a row is replaced when its requests change", () => {
  const stable = new StableHomeRows();
  stable.rowsFor(homeSections(BOARD), FULL_HOME);
  const answered = withChatUpdate(BOARD, chat("asks", "running", 2));
  const stack = stable.rowsFor(homeSections(answered), FULL_HOME).find((row) => row.kind === "requests");
  assert.deepEqual(stack?.kind === "requests" && stack.chats.map(({ id }) => id), ["needs-ok"]);
});
