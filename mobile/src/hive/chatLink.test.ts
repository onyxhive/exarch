import assert from "node:assert/strict";
import { test } from "node:test";
import { chatLinkTarget, isChatUnder } from "./chatLink.ts";
import type { SavedHive } from "./savedHives.ts";

const hives: SavedHive[] = [
  { id: "mac", name: "MacBook", address: "my-macbook", token: "" },
  { id: "server", name: "Exarch", address: "ws://Exarch.taildb83e9.ts.net:7878/ws", token: "" },
  { id: "other-tailnet", name: "Exarch elsewhere", address: "exarch.other.ts.net", token: "" },
  { id: "ip", name: "By IP", address: "100.69.0.1", token: "" },
];

test("opens the chat on the saved hive the link names", () => {
  assert.deepEqual(chatLinkTarget({ hive: "server", chat: "chat-1" }, hives), { hiveId: "server", chatId: "chat-1" });
  assert.deepEqual(chatLinkTarget({ hive: " ip ", chat: "c" }, hives), { hiveId: "ip", chatId: "c" });
});

test("takes the first value of repeated params", () => {
  assert.deepEqual(chatLinkTarget({ hive: ["mac", "server"], chat: ["a", "b"] }, hives), {
    hiveId: "mac",
    chatId: "a",
  });
});

test("finds nothing for an unknown hive or a link without a chat", () => {
  assert.equal(chatLinkTarget({ hive: "gone", chat: "c" }, hives), null);
  assert.equal(chatLinkTarget({ hive: "ip" }, hives), null);
  assert.equal(chatLinkTarget({ chat: "c" }, hives), null);
  assert.equal(chatLinkTarget({ hive: " ", chat: "c" }, []), null);
});

const home = { key: "home", name: "index" };
const link = { key: "link", name: "open" };
const target = { hiveId: "mac", chatId: "c" };

test("stays on the chat right under the link, whatever line it was opened at", () => {
  const chat = { key: "chat", name: "[hiveId]/[chatId]", params: { ...target, lineId: "l1" } };
  assert.equal(isChatUnder("link", target, [home, chat, link]), true);
  assert.equal(isChatUnder("link", target, [home, chat, link, { key: "ready", name: "index" }]), true);
});

test("opens the chat when another screen is right under the link", () => {
  const chat = { key: "chat", name: "[hiveId]/[chatId]", params: target };
  const changes = { key: "changes", name: "[hiveId]/changes/[chatId]", params: target };
  assert.equal(isChatUnder("link", target, [home, link]), false);
  assert.equal(isChatUnder("link", target, [link]), false);
  assert.equal(isChatUnder("link", target, [home, chat, changes, link]), false);
  assert.equal(isChatUnder("link", { hiveId: "server", chatId: "c" }, [home, chat, link]), false);
  assert.equal(isChatUnder("link", { hiveId: "mac", chatId: "d" }, [home, chat, link]), false);
});
