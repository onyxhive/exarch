import assert from "node:assert/strict";
import { test } from "node:test";
import { stableTasks } from "./stableTasks.ts";

interface FakeChat {
  id: string;
  updatedAt: number;
}

const MINUTE = 60_000;

function taskOf(chat: FakeChat, now: number) {
  return { id: chat.id, elapsed: `${Math.floor((now - chat.updatedAt) / MINUTE)}m` };
}

test("hands back the same task while its chat and elapsed label stay the same", () => {
  const tasks = stableTasks(taskOf);
  const chat = { id: "c1", updatedAt: 0 };
  const first = tasks(chat, 10_000);
  assert.equal(tasks(chat, 20_000), first);
  assert.notEqual(tasks(chat, MINUTE), first);
});

test("builds a new task once the chat itself is replaced", () => {
  const tasks = stableTasks(taskOf);
  const first = tasks({ id: "c1", updatedAt: 0 }, 0);
  const updated = tasks({ id: "c1", updatedAt: 0 }, 0);
  assert.notEqual(updated, first);
  assert.deepEqual(updated, first);
});
