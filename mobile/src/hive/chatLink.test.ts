import assert from "node:assert/strict";
import { test } from "node:test";
import { chatLinkTarget } from "./chatLink.ts";
import type { SavedHive } from "./savedHives.ts";

const hives: SavedHive[] = [
  { id: "mac", name: "MacBook", address: "my-macbook", token: "" },
  { id: "server", name: "Exarch", address: "ws://Exarch.taildb83e9.ts.net:7878/ws", token: "" },
  { id: "other-tailnet", name: "Exarch elsewhere", address: "exarch.other.ts.net", token: "" },
  { id: "ip", name: "By IP", address: "100.69.0.1", token: "" },
];

test("opens the chat on the saved hive whose full machine name matches, ignoring case", () => {
  assert.deepEqual(chatLinkTarget({ host: "EXARCH.taildb83e9.ts.net", chat: "chat-1" }, hives), {
    hiveId: "server",
    chatId: "chat-1",
  });
  assert.deepEqual(chatLinkTarget({ host: "exarch.other.ts.net", chat: "c" }, hives), {
    hiveId: "other-tailnet",
    chatId: "c",
  });
});

test("matches a hive saved under its short name to the full name in the link", () => {
  assert.deepEqual(chatLinkTarget({ host: "my-macbook.taildb83e9.ts.net", chat: "c2" }, hives), {
    hiveId: "mac",
    chatId: "c2",
  });
  assert.deepEqual(chatLinkTarget({ host: "exarch", chat: "c3" }, hives), { hiveId: "server", chatId: "c3" });
});

test("takes the first value of repeated params", () => {
  assert.deepEqual(chatLinkTarget({ host: ["exarch", "my-macbook"], chat: ["a", "b"] }, hives), {
    hiveId: "server",
    chatId: "a",
  });
});

test("finds nothing for an unknown host or a link without a chat", () => {
  assert.equal(chatLinkTarget({ host: "stranger.ts.net", chat: "c" }, hives), null);
  assert.equal(chatLinkTarget({ host: "exarch" }, hives), null);
  assert.equal(chatLinkTarget({ chat: "c" }, hives), null);
  assert.equal(chatLinkTarget({ host: " ", chat: "c" }, []), null);
});
