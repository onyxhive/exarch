import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import {
  emptyBoard,
  EVERYWHERE,
  hasMorePages,
  isKnownChat,
  LiveDuringLoads,
  scopeWithin,
  sectionCount,
  sectionOf,
  withChatUpdate,
  withCollapsedSectionsForgotten,
  withCounts,
  withExpanded,
  withFirstPage,
  withPageAppended,
  withSectionLoaded,
  type Board,
  type ChatCounts,
  type SectionId,
} from "./board.ts";
import {
  hasActiveSectionsInSync,
  isBoardSnapshot,
  savedBoard,
  unloadedExpandedSections,
  withChanges,
} from "./boardCache.ts";

function chat(id: string, state: TaskStatus, updatedAt: number, overrides: Partial<Chat> = {}): Chat {
  return {
    id,
    workspaceId: "w1",
    projectId: "p1",
    provider: "Claude Code",
    command: "claude",
    model: "default",
    effort: "",
    permissionMode: "default",
    fastMode: false,
    ultracode: false,
    agent: "",
    sessionId: id,
    title: id,
    state,
    createdAt: 0,
    updatedAt,
    lastUserMessageAt: updatedAt,
    branch: null,
    worktreePath: null,
    isWorktreeRemoved: false,
    ...overrides,
  };
}

function counts(partial: Partial<ChatCounts>): ChatCounts {
  return { permission: 0, question: 0, review: 0, running: 0, failed: 0, done: 0, ...partial };
}

function idsIn(board: Board, id: SectionId): string[] {
  return board.sections[id].chats.map((candidate) => candidate.id);
}

function loadedBoard(): Board {
  let board = emptyBoard(EVERYWHERE);
  board = withSectionLoaded(board, "waiting", { chats: [chat("ask", "question", 5)], nextCursor: null });
  board = withSectionLoaded(board, "running", { chats: [chat("run", "running", 7)], nextCursor: null });
  return withCounts(board, counts({ question: 1, running: 1, done: 40, failed: 2 }));
}

test("maps every chat state onto the board sections", () => {
  const mapping = (["permission", "question", "review", "running", "failed", "done"] as const).map(sectionOf);
  assert.deepEqual(mapping, ["waiting", "waiting", "waiting", "running", "failed", "done"]);
});

test("starts with active sections open and finished sections collapsed and unloaded", () => {
  const board = emptyBoard(EVERYWHERE);
  assert.equal(board.sections.waiting.isExpanded, true);
  assert.equal(board.sections.done.isExpanded, false);
  assert.equal(board.sections.done.isLoaded, false);
  assert.equal(sectionCount(withCounts(board, counts({ permission: 1, review: 2 })), "waiting"), 3);
});

test("moves a chat between sections and counts when its state changes", () => {
  const board = withChatUpdate(loadedBoard(), chat("run", "permission", 9));
  assert.deepEqual(idsIn(board, "running"), []);
  assert.deepEqual(idsIn(board, "waiting"), ["run", "ask"]);
  assert.equal(board.counts.running, 0);
  assert.equal(board.counts.permission, 1);
});

test("only bumps the count when a chat finishes into a section that is not loaded", () => {
  const board = withChatUpdate(loadedBoard(), chat("run", "done", 9));
  assert.deepEqual(idsIn(board, "running"), []);
  assert.deepEqual(idsIn(board, "done"), []);
  assert.equal(board.counts.done, 41);
  assert.equal(isKnownChat(board, "run"), false);
});

test("puts a finished chat at the top of a loaded finished section", () => {
  const expanded = withExpanded(loadedBoard(), "done", true);
  const page = { chats: [chat("d2", "done", 4), chat("d1", "done", 3)], nextCursor: "c1" };
  const board = withChatUpdate(withFirstPage(expanded, "done", page), chat("run", "done", 9));
  assert.deepEqual(idsIn(board, "done"), ["run", "d2", "d1"]);
});

test("updates a chat in place when its state stays the same", () => {
  const board = withChatUpdate(loadedBoard(), chat("ask", "question", 5, { title: "Renamed" }));
  assert.equal(board.sections.waiting.chats[0].title, "Renamed");
  assert.deepEqual(board.counts, loadedBoard().counts);
});

test("adds a new chat to the top of its section and counts it", () => {
  const board = withChatUpdate(loadedBoard(), chat("fresh", "running", 20));
  assert.deepEqual(idsIn(board, "running"), ["fresh", "run"]);
  assert.equal(board.counts.running, 2);
});

test("ignores chats outside the current scope", () => {
  const scoped = withSectionLoaded(emptyBoard({ workspaceId: "w1", projectId: "p1" }), "running", {
    chats: [chat("run", "running", 7)],
    nextCursor: null,
  });
  const elsewhere = chat("other", "running", 9, { projectId: "p2" });
  assert.equal(withChatUpdate(scoped, elsewhere), scoped);
});

test("appends later pages without duplicates and stops at a null cursor", () => {
  let board = withExpanded(loadedBoard(), "done", true);
  board = withFirstPage(board, "done", { chats: [chat("d3", "done", 3), chat("d2", "done", 2)], nextCursor: "c1" });
  assert.equal(hasMorePages(board.sections.done), true);
  board = withPageAppended(board, "done", { chats: [chat("d2", "done", 2), chat("d1", "done", 1)], nextCursor: null });
  assert.deepEqual(idsIn(board, "done"), ["d3", "d2", "d1"]);
  assert.equal(hasMorePages(board.sections.done), false);
});

test("ignores a page for a section that was forgotten meanwhile", () => {
  const board = loadedBoard();
  assert.equal(withPageAppended(board, "failed", { chats: [chat("f", "failed", 1)], nextCursor: null }), board);
});

test("refreshes the first page window of an expanded section and keeps older pages already loaded", () => {
  let board = withExpanded(loadedBoard(), "done", true);
  board = withFirstPage(board, "done", { chats: [chat("d4", "done", 4), chat("d3", "done", 3)], nextCursor: "c1" });
  board = withPageAppended(board, "done", { chats: [chat("d2", "done", 2), chat("d1", "done", 1)], nextCursor: "c2" });
  board = withFirstPage(board, "done", { chats: [chat("d5", "done", 5), chat("d3", "done", 3)], nextCursor: "c3" });
  assert.deepEqual(idsIn(board, "done"), ["d5", "d3", "d2", "d1"]);
  assert.equal(board.sections.done.nextCursor, "c2");
});

test("a loaded active section replaces stale copies of its chats elsewhere", () => {
  const stale = loadedBoard();
  const board = withSectionLoaded(stale, "waiting", { chats: [chat("run", "review", 8)], nextCursor: null });
  assert.deepEqual(idsIn(board, "waiting"), ["run"]);
  assert.deepEqual(idsIn(board, "running"), []);
});

test("forgets collapsed finished sections on reconnect and keeps expanded ones", () => {
  let board = withExpanded(loadedBoard(), "done", true);
  board = withFirstPage(board, "done", { chats: [chat("d1", "done", 1)], nextCursor: null });
  board = withFirstPage(board, "failed", { chats: [chat("f1", "failed", 1)], nextCursor: null });
  const forgotten = withCollapsedSectionsForgotten(board);
  assert.equal(forgotten.sections.failed.isLoaded, false);
  assert.deepEqual(idsIn(forgotten, "done"), ["d1"]);
});

test("replays live updates that raced a load onto the loaded result", () => {
  const live = new LiveDuringLoads();
  live.note(chat("ignored", "running", 1));
  live.begin();
  live.note(chat("run", "done", 9));
  const stale = withSectionLoaded(emptyBoard(EVERYWHERE), "running", {
    chats: [chat("run", "running", 7)],
    nextCursor: null,
  });
  const board = live.replayedOnto(withCounts(stale, counts({ running: 1 })));
  live.end();
  assert.deepEqual(idsIn(board, "running"), []);
  assert.deepEqual(board.counts, counts({ done: 1 }));
  assert.equal(live.replayedOnto(stale), stale);
});

test("falls back to a wider scope when the workspace or project disappears", () => {
  const workspaces = [{ id: "w1", projects: [{ id: "p1" }] }] as unknown as Workspace[];
  assert.deepEqual(scopeWithin({ workspaceId: "w1", projectId: "p1" }, workspaces), { workspaceId: "w1", projectId: "p1" });
  assert.deepEqual(scopeWithin({ workspaceId: "w1", projectId: "gone" }, workspaces), { workspaceId: "w1", projectId: null });
  assert.deepEqual(scopeWithin({ workspaceId: "gone", projectId: null }, workspaces), EVERYWHERE);
});

function doneChats(count: number): Chat[] {
  return Array.from({ length: count }, (_, index) => chat(`d${index}`, "done", 100 - index));
}

test("saves active sections whole and only the first page of an expanded finished section", () => {
  let board = withExpanded(loadedBoard(), "done", true);
  board = withFirstPage(board, "done", { chats: doneChats(30), nextCursor: "c1" });
  board = withPageAppended(board, "done", { chats: doneChats(45).slice(30), nextCursor: "c2" });
  board = withFirstPage(board, "failed", { chats: [chat("f1", "failed", 1)], nextCursor: null });
  const saved = savedBoard(board);
  assert.deepEqual(idsIn(saved, "running"), ["run"]);
  assert.equal(saved.sections.waiting.isLoaded, true);
  assert.deepEqual(idsIn(saved, "done"), doneChats(30).map((candidate) => candidate.id));
  assert.deepEqual([saved.sections.done.isLoaded, saved.sections.done.nextCursor], [false, null]);
  assert.deepEqual(idsIn(saved, "failed"), []);
  assert.deepEqual(unloadedExpandedSections(saved), ["done"]);
});

test("accepts a saved board read back from storage and refuses anything else", () => {
  const snapshot = { board: savedBoard(loadedBoard()), syncedAt: 42 };
  assert.equal(isBoardSnapshot(JSON.parse(JSON.stringify(snapshot))), true);
  assert.equal(isBoardSnapshot({ board: { scope: EVERYWHERE }, syncedAt: 1 }), false);
  assert.equal(isBoardSnapshot({ ...snapshot, syncedAt: "soon" }), false);
  assert.equal(isBoardSnapshot(null), false);
});

test("replaces a saved first page wholesale when the fresh first page arrives", () => {
  const saved = savedBoard(withFirstPage(withExpanded(loadedBoard(), "done", true), "done", {
    chats: doneChats(3),
    nextCursor: "old",
  }));
  const board = withFirstPage(saved, "done", { chats: [chat("new", "done", 200), ...doneChats(1)], nextCursor: "c1" });
  assert.deepEqual(idsIn(board, "done"), ["new", "d0"]);
  assert.deepEqual([board.sections.done.isLoaded, board.sections.done.nextCursor], [true, "c1"]);
});

test("catches a saved board up with changed chats and fresh counts", () => {
  const saved = savedBoard(loadedBoard());
  const changes = [chat("ask", "running", 30), chat("fresh", "permission", 31)];
  const caughtUp = withCounts(withChanges(saved, changes), counts({ permission: 1, running: 2, done: 40 }));
  assert.deepEqual(idsIn(caughtUp, "waiting"), ["fresh"]);
  assert.deepEqual(idsIn(caughtUp, "running"), ["ask", "run"]);
  assert.equal(hasActiveSectionsInSync(caughtUp), true);
});

test("notices when saved active sections disagree with the counts after catching up", () => {
  const saved = savedBoard(loadedBoard());
  const removedElsewhere = withCounts(saved, counts({ question: 1, running: 0 }));
  assert.equal(hasActiveSectionsInSync(removedElsewhere), false);
  assert.equal(hasActiveSectionsInSync(emptyBoard(EVERYWHERE)), false);
});
