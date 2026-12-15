import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus } from "@desktop/types";
import { emptyBoard, EVERYWHERE, withChatUpdate, withExpanded, withSectionLoaded, type Board } from "./board.ts";
import { homeRows, homeSections } from "./homeSections.ts";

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

test("a collapsed section shows only its header until it is opened", () => {
  const keys = (board: Board) => homeRows(homeSections(board), null).map((row) => row.key);
  assert.deepEqual(keys(BOARD).slice(-2), ["works", "section:done"]);
  assert.deepEqual(keys(withExpanded(BOARD, "done", true)).slice(-2), ["section:done", "closed"]);
});

test("a filter keeps one section and opens it", () => {
  assert.deepEqual(
    homeRows(homeSections(BOARD), "running").map((row) => row.key),
    ["section:running", "works"],
  );
  assert.deepEqual(
    homeRows(homeSections(BOARD), "done").map((row) => row.key),
    ["section:done", "closed"],
  );
});
