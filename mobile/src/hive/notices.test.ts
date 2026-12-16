import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import {
  hasUnnamedChats,
  hasUnseen,
  isMachineNotices,
  MAX_NOTICES,
  NEVER_LOADED,
  noticesAcross,
  withAllSeen,
  withChatChanged,
  withChatShown,
  withForgottenMoments,
  withNoticeSeen,
  withRefreshedChats,
  type MachineNotices,
} from "./notices.ts";

const WORKSPACES = [{ id: "w", name: "Lyxa", projects: [{ id: "p", name: "api" }] }] as Workspace[];

function chat(id: string, state: TaskStatus, updatedAt: number, createdAt = 0): Chat {
  return { id, state, title: id, workspaceId: "w", projectId: "p", createdAt, updatedAt } as Chat;
}

function loaded(...chats: Chat[]): MachineNotices {
  return withRefreshedChats(NEVER_LOADED, chats);
}

function idsIn({ chats }: MachineNotices): string[] {
  return chats.map(({ id }) => id);
}

function newIdsIn(notices: MachineNotices): string[] {
  const machine = { hiveId: "h", name: "Mac", notices, workspaces: null };
  return noticesAcross([machine])
    .filter(({ isNew }) => isNew)
    .map((notice) => notice.chat.id);
}

test("everything found on the first load counts as seen, and what happens next is new", () => {
  const first = loaded(chat("old", "review", 5), chat("asks", "question", 9));
  assert.equal(hasUnseen(first), false);
  const next = withChatChanged(first, chat("fresh", "failed", 10));
  assert.deepEqual(newIdsIn(next), ["fresh"]);
});

test("the first notice on a machine that had none is new", () => {
  assert.deepEqual(newIdsIn(withChatChanged(loaded(), chat("fresh", "review", 3))), ["fresh"]);
});

test("nothing is new before the machine has answered once", () => {
  assert.equal(hasUnseen(withChatChanged(NEVER_LOADED, chat("live", "review", 3))), false);
});

test("a later load keeps the seen moment, so what happened while away is new", () => {
  const old = chat("old", "review", 5);
  const away = withRefreshedChats(loaded(old), [chat("fresh", "permission", 8), old]);
  assert.deepEqual(idsIn(away), ["fresh", "old"]);
  assert.deepEqual(newIdsIn(away), ["fresh"]);
});

test("a chat that runs again or is marked done leaves the list", () => {
  const notices = loaded(chat("a", "review", 5), chat("b", "question", 6));
  assert.deepEqual(idsIn(withChatChanged(notices, chat("a", "running", 7))), ["b"]);
  assert.deepEqual(idsIn(withChatChanged(notices, chat("b", "done", 7))), ["a"]);
});

test("a change that does not touch the list keeps the same value", () => {
  const notices = loaded(chat("a", "review", 5));
  assert.equal(withChatChanged(notices, chat("b", "running", 7)), notices);
});

test("a chat that was created but never ran is not a finished one", () => {
  assert.deepEqual(idsIn(withChatChanged(loaded(), chat("empty", "review", 7, 7))), []);
});

test("a new title does not make a seen notice new again", () => {
  const seen = withAllSeen(withChatChanged(loaded(), chat("a", "review", 5)));
  assert.equal(hasUnseen(withChatChanged(seen, { ...chat("a", "review", 5), title: "Renamed" })), false);
});

test("opening a chat makes only its own notice seen, until something happens again", () => {
  const notices = [chat("a", "review", 5), chat("b", "review", 6)].reduce(withChatChanged, loaded());
  const opened = withNoticeSeen(notices, "a");
  assert.deepEqual(newIdsIn(opened), ["b"]);
  assert.deepEqual(newIdsIn(withChatChanged(opened, chat("a", "question", 9))), ["a", "b"]);
  assert.equal(withNoticeSeen(opened, "unknown"), opened);
});

test("a chat shown on screen before the list knows about it arrives as seen", () => {
  const shown = withChatShown(loaded(), chat("a", "review", 5));
  assert.equal(hasUnseen(withChatChanged(shown, chat("a", "review", 5))), false);
  assert.equal(withChatShown(shown, chat("a", "running", 9)), shown);
});

test("seeing all uses the machine's own times and forgets the single chats", () => {
  const notices = [chat("a", "review", 5), chat("b", "review", 6)].reduce(withChatChanged, loaded());
  const seen = withAllSeen(withNoticeSeen(notices, "a"));
  assert.deepEqual([seen.seenUntil, seen.seenChats], [6, {}]);
  assert.equal(withAllSeen(seen), seen);
});

test("seen moments of chats that left the list are forgotten", () => {
  const notices = { ...loaded(chat("a", "review", 5)), seenUntil: 1, seenChats: { a: 5, gone: 9 } };
  assert.deepEqual(withForgottenMoments(notices).seenChats, { a: 5 });
});

test("keeps only the newest notices", () => {
  const many = Array.from({ length: MAX_NOTICES + 5 }, (_, index) => chat(`c${index}`, "review", index + 1));
  const notices = loaded(...many);
  assert.equal(notices.chats.length, MAX_NOTICES);
  assert.equal(notices.chats[0].updatedAt, MAX_NOTICES + 5);
});

test("joins every machine newest first with names and reasons", () => {
  const mac = { hiveId: "h1", name: "Mac", workspaces: WORKSPACES, notices: loaded(chat("a", "permission", 5)) };
  const server = { hiveId: "h2", name: "Server", workspaces: null, notices: loaded(chat("a", "review", 8)) };
  const shown = noticesAcross([mac, server]).map(({ key, machineName, reason, workspaceName, projectName }) => {
    return [key, machineName, reason, workspaceName, projectName];
  });
  assert.deepEqual(shown, [
    ["h2:a", "Server", "finished", null, null],
    ["h1:a", "Mac", "approval", "Lyxa", "api"],
  ]);
});

test("notices the names that are still missing", () => {
  const notices = loaded(chat("a", "review", 5));
  assert.equal(hasUnnamedChats(notices, WORKSPACES), false);
  assert.equal(hasUnnamedChats(notices, null), true);
  assert.equal(hasUnnamedChats(loaded(), null), false);
});

test("accepts what it saved and refuses anything damaged", () => {
  const notices = withChatShown(loaded(chat("a", "review", 5)), chat("a", "review", 9));
  const saved: unknown = JSON.parse(JSON.stringify(notices));
  assert.equal(isMachineNotices(saved), true);
  assert.equal(isMachineNotices(NEVER_LOADED), true);
  assert.equal(isMachineNotices({ chats: [{ id: "a" }], seenUntil: 1, seenChats: {} }), false);
  assert.equal(isMachineNotices({ chats: [], seenUntil: "1", seenChats: {} }), false);
  assert.equal(isMachineNotices({ chats: [], seenUntil: 1, seenChats: { a: null } }), false);
  assert.equal(isMachineNotices(null), false);
});
