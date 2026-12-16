import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus } from "@desktop/types";
import { noticeChats, refreshedNotices } from "./noticeRefresh.ts";
import { hasUnseen, NEVER_LOADED, withChatShown, withRefreshedChats, type MachineNotices } from "./notices.ts";
import { NoticeUpdates, type ChatUpdate } from "./noticeUpdates.ts";
import type { ChatCaller } from "./singleChat.ts";

const PHONE_CLOCK_AHEAD = 1_000_000;

function chat(id: string, state: TaskStatus, updatedAt: number): Chat {
  return { id, state, title: id, workspaceId: "w", projectId: "p", createdAt: 0, updatedAt } as Chat;
}

function real(id: string, state: TaskStatus, updatedAt: number): ChatUpdate {
  return { chat: chat(id, state, updatedAt), isGuess: false };
}

function guess(id: string, state: TaskStatus): ChatUpdate {
  return { chat: chat(id, state, PHONE_CLOCK_AHEAD), isGuess: true };
}

function idsIn({ chats }: MachineNotices): string[] {
  return chats.map(({ id }) => id);
}

function after(notices: MachineNotices, ...updates: ChatUpdate[]): MachineNotices {
  const applied = new NoticeUpdates();
  return updates.reduce((current, update) => applied.appliedTo(current, update), notices);
}

function machineAnswering(answer: unknown) {
  const calls: unknown[] = [];
  const caller: ChatCaller = {
    call: async <T>(cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      return answer as T;
    },
  };
  return { caller, calls };
}

test("one call asks the whole machine for what needs the user or ended", async () => {
  const { caller, calls } = machineAnswering({ chats: [chat("a", "review", 5), { id: "broken" }], nextCursor: null });
  assert.deepEqual((await noticeChats(caller)).map(({ id }) => id), ["a"]);
  const states = ["permission", "question", "review", "failed"];
  const args = { workspaceId: null, projectId: null, states, cursor: null, limit: 100 };
  assert.deepEqual(calls, [["list_chats_page", args]]);
});

test("an unreadable answer is a failure, not an empty list", async () => {
  await assert.rejects(noticeChats(machineAnswering({}).caller));
  await assert.rejects(noticeChats(machineAnswering(null).caller));
});

test("what changes during the load wins over the loaded list", () => {
  const live = [real("a", "running", 6), real("b", "review", 7)];
  const refreshed = refreshedNotices(NEVER_LOADED, [chat("a", "review", 5)], live);
  assert.deepEqual(idsIn(refreshed), ["b"]);
  assert.equal(hasUnseen(refreshed), true);
});

test("a chat open on screen during the load stays seen", () => {
  const shown = withChatShown(withRefreshedChats(NEVER_LOADED, []), chat("a", "review", 5));
  assert.equal(hasUnseen(refreshedNotices(shown, [chat("a", "review", 5)], [])), false);
});

test("marking done on the phone removes the notice at once, even during a load", () => {
  const notices = withRefreshedChats(NEVER_LOADED, [chat("a", "review", 5)]);
  assert.deepEqual(idsIn(after(notices, guess("a", "done"))), []);
  assert.deepEqual(idsIn(refreshedNotices(notices, [chat("a", "review", 5)], [guess("a", "done")])), []);
});

test("reopening a chat by hand brings it back as seen, with the machine's time", () => {
  const notices = withRefreshedChats(NEVER_LOADED, [chat("a", "review", 5)]);
  const done = after(notices, guess("a", "done"), real("a", "done", 6));
  const reopened = after(done, guess("a", "review"), real("a", "review", 7));
  assert.equal(reopened.chats[0].updatedAt, 7);
  assert.equal(hasUnseen(reopened), false);
});

test("the next thing that happens in a reopened chat is new", () => {
  const notices = withRefreshedChats(NEVER_LOADED, []);
  const reopened = [guess("a", "review"), real("a", "review", 7), real("a", "running", 8), real("a", "review", 9)];
  assert.equal(hasUnseen(after(notices, ...reopened)), true);
});

test("a failed change puts the notice back as it was", () => {
  const notices = withRefreshedChats(NEVER_LOADED, [chat("a", "review", 5)]);
  const restored = after(notices, guess("a", "done"), real("a", "review", 5));
  assert.deepEqual(idsIn(restored), ["a"]);
  assert.equal(hasUnseen(restored), false);
});
