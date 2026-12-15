import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat, TaskStatus } from "@desktop/types";
import type { HomeRow } from "./homeSections.ts";
import { chatsToFetch, likelyChats, READY_CHATS } from "./likelyChats.ts";

function chat(id: string, state: TaskStatus): Chat {
  return { id, state, updatedAt: 5 } as Chat;
}

function rowOf(entry: Chat): HomeRow {
  return { kind: "chat", key: entry.id, sectionId: "waiting", chat: entry };
}

test("the first few chats on screen are the likely ones, requests first", () => {
  const rows: HomeRow[] = [
    { kind: "heading", key: "heading", title: "Needs you", skippable: null },
    { kind: "requests", key: "requests", chats: [chat("ask", "question"), chat("ok", "permission")] },
    ...["a", "b", "c"].map((id) => rowOf(chat(id, "review"))),
  ];
  assert.deepEqual(likelyChats(rows).map(({ id }) => id), ["ask", "ok", "a", "b"]);
  assert.equal(likelyChats(rows).length, READY_CHATS);
});

test("only chats that need you and changed since they were saved are fetched", () => {
  const chats = [chat("saved", "review"), chat("changed", "review"), chat("new", "question"), chat("busy", "running")];
  const versions: Record<string, number> = { saved: 5, changed: 4 };
  assert.deepEqual(chatsToFetch(chats, (id) => versions[id]).map(({ id }) => id), ["changed", "new"]);
});
