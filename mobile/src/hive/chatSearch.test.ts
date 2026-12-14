import assert from "node:assert/strict";
import { test } from "node:test";
import type { Chat } from "@desktop/types";
import {
  fetchSearchPage,
  MAX_SEARCH_CHARS,
  searchTextOf,
  snippetOf,
  withNextPage,
  type ChatSearchHit,
  type SearchCaller,
} from "./chatSearch.ts";

function hit(chatId: string, matchedIn: ChatSearchHit["matchedIn"] = "user"): ChatSearchHit {
  return {
    chat: { id: chatId, title: chatId } as Chat,
    matchedIn,
    lineId: `${chatId}-line`,
    snippet: `about ${chatId}`,
  };
}

function callerAnswering(answer: () => unknown) {
  const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
  const caller: SearchCaller = {
    call: async <T>(cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return answer() as T;
    },
  };
  return { caller, calls };
}

test("trims the typed text and caps it at the hive's limit", () => {
  assert.equal(searchTextOf("  deploy notes  "), "deploy notes");
  assert.equal(searchTextOf("   "), "");
  assert.equal(searchTextOf("x".repeat(MAX_SEARCH_CHARS + 5)).length, MAX_SEARCH_CHARS);
});

test("appends the next page without repeating a chat already shown", () => {
  const first = { hits: [hit("a"), hit("b")], nextCursor: "2" };
  const merged = withNextPage(first, { hits: [hit("b"), hit("c")], nextCursor: null });
  assert.deepEqual(
    merged.hits.map((shown) => shown.chat.id),
    ["a", "b", "c"],
  );
  assert.equal(merged.nextCursor, null);
});

test("shows a snippet only when the match is inside the conversation", () => {
  assert.equal(snippetOf(hit("a", "agent")), "about a");
  assert.equal(snippetOf(hit("a", "title")), null);
});

test("asks for the next page with the cursor the hive handed out", async () => {
  const hive = callerAnswering(() => ({ hits: [], nextCursor: null }));
  await fetchSearchPage(hive.caller, "deploy");
  await fetchSearchPage(hive.caller, "deploy", "20");
  assert.deepEqual(hive.calls, [
    { cmd: "search_chats", args: { query: "deploy" } },
    { cmd: "search_chats", args: { query: "deploy", cursor: "20" } },
  ]);
});

test("explains that an older hive cannot search", async () => {
  const outdated = callerAnswering(() => {
    throw new Error("unknown command: search_chats");
  });
  await assert.rejects(fetchSearchPage(outdated.caller, "deploy"), /Update Onyx Hive/);
  const offline = callerAnswering(() => {
    throw new Error("The hive is not connected");
  });
  await assert.rejects(fetchSearchPage(offline.caller, "deploy"), /not connected/);
});
