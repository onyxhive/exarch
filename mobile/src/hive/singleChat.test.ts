import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchChat, isChat, type ChatCaller } from "./singleChat.ts";

function hiveAnswering(answers: Record<string, () => unknown>) {
  const asked: string[] = [];
  const caller: ChatCaller = {
    call: async <T>(cmd: string) => {
      asked.push(cmd);
      return answers[cmd]() as T;
    },
  };
  return { caller, asked };
}

const refused = () => {
  throw new Error("not allowed remotely");
};

test("asks the hive for just the open chat", async () => {
  const hive = hiveAnswering({ get_chat: () => ({ id: "c1", title: "One" }) });
  assert.deepEqual(await fetchChat(hive.caller, "c1"), { id: "c1", title: "One" });
  assert.deepEqual(hive.asked, ["get_chat"]);
});

test("falls back to the chat list on a hive without get_chat", async () => {
  const hive = hiveAnswering({
    get_chat: refused,
    list_chats: () => [
      { id: "c0", title: "Zero" },
      { id: "c1", title: "One" },
    ],
  });
  assert.deepEqual(await fetchChat(hive.caller, "c1"), { id: "c1", title: "One" });
  assert.deepEqual(hive.asked, ["get_chat", "list_chats"]);
  await assert.rejects(fetchChat(hive.caller, "c9"), /chat not found/);
});

test("passes other failures through without the fallback", async () => {
  const hive = hiveAnswering({
    get_chat: () => {
      throw new Error("chat not found");
    },
  });
  await assert.rejects(fetchChat(hive.caller, "c1"), /chat not found/);
  assert.deepEqual(hive.asked, ["get_chat"]);
});

test("recognises a cached chat", () => {
  assert.equal(isChat({ id: "c1", title: "One" }), true);
  assert.equal(isChat({ id: "c1" }), false);
  assert.equal(isChat(null), false);
});
