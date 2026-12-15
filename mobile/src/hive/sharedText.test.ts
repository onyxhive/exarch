import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SHARED_PROMPT_LENGTH, sharedPrompt, shareRoute } from "./sharedText.ts";
import type { SavedHive } from "./savedHives.ts";

const mac: SavedHive = { id: "mac", name: "MacBook", address: "my-macbook", token: "" };
const server: SavedHive = { id: "server", name: "Exarch", address: "exarch", token: "" };

test("prefers the shared text and falls back to the shared link", () => {
  const shared = { text: "  Look at https://example.com  ", webUrl: "https://example.com" };
  assert.equal(sharedPrompt(shared), "Look at https://example.com");
  assert.equal(sharedPrompt({ text: "   ", webUrl: " https://example.com/a " }), "https://example.com/a");
  assert.equal(sharedPrompt({ text: null, webUrl: null }), "");
});

test("caps a very long share so it fits in a route param", () => {
  assert.equal(sharedPrompt({ text: "x".repeat(MAX_SHARED_PROMPT_LENGTH + 5) }).length, MAX_SHARED_PROMPT_LENGTH);
});

test("opens the new session on the only hive, asks which hive when there are several, and goes home with none", () => {
  assert.deepEqual(shareRoute("hi", [mac]), { pathname: "/[hiveId]/new", params: { hiveId: "mac", prompt: "hi" } });
  assert.deepEqual(shareRoute("hi", [mac, server]), { pathname: "/share", params: { prompt: "hi" } });
  assert.deepEqual(shareRoute("hi", []), { pathname: "/" });
});
