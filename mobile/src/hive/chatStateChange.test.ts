import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat } from "@desktop/types";
import { changeChatState, isGuessedChat, type ChatStateClient } from "./chatStateChange.ts";

const CHAT = { id: "c1", title: "Fix login", state: "failed", updatedAt: 5 } as Chat;

function fakeClient(answer: () => Promise<unknown>) {
  const listeners = new Set<(payload: unknown) => void>();
  const shown: string[] = [];
  const calls: unknown[] = [];
  const client: ChatStateClient = {
    call: <T>(_cmd: string, args?: Record<string, unknown>) => {
      calls.push(args);
      return answer() as Promise<T>;
    },
    on: (_name, listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (_name, payload) => {
      shown.push((payload as Chat).state);
      listeners.forEach((listener) => listener(payload));
    },
  };
  return { client, shown, calls };
}

test("shows the new state at once and saves it", async () => {
  const { client, shown, calls } = fakeClient(() => Promise.resolve());
  const change = changeChatState(client, CHAT, "done");
  assert.deepEqual(shown, ["done"]);
  await change.saved;
  assert.deepEqual(calls, [{ chatId: "c1", state: "done" }]);
});

test("puts the old state back when saving fails", async () => {
  const { client, shown } = fakeClient(() => Promise.reject(new Error("offline")));
  await assert.rejects(changeChatState(client, CHAT, "done").saved, /offline/);
  assert.deepEqual(shown, ["done", "failed"]);
});

test("keeps a newer server update when saving fails", async () => {
  let fail = (_failure: Error) => {};
  const { client, shown } = fakeClient(() => new Promise((_resolve, reject) => (fail = reject)));
  const change = changeChatState(client, CHAT, "done");
  client.emit("chat-updated", { ...CHAT, state: "running" });
  fail(new Error("offline"));
  await assert.rejects(change.saved);
  assert.deepEqual(shown, ["done", "running"]);
});

test("undo restores the state the chat had before", async () => {
  const { client, shown, calls } = fakeClient(() => Promise.resolve());
  await changeChatState(client, CHAT, "done").undo();
  assert.deepEqual(shown, ["done", "failed"]);
  assert.deepEqual(calls.at(-1), { chatId: "c1", state: "failed" });
});

test("undo does nothing more when the change never reached the server", async () => {
  const { client, calls } = fakeClient(() => Promise.reject(new Error("offline")));
  await changeChatState(client, CHAT, "done").undo();
  assert.equal(calls.length, 1);
});

test("tells the state shown early apart from what the machine said", async () => {
  const { client } = fakeClient(() => Promise.reject(new Error("offline")));
  const guesses: boolean[] = [];
  client.on("chat-updated", (chat) => guesses.push(isGuessedChat(chat as Chat)));
  await assert.rejects(changeChatState(client, CHAT, "done").saved);
  assert.deepEqual(guesses, [true, false]);
});
