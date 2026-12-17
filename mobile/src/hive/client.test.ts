import assert from "node:assert/strict";
import { mock, test } from "node:test";
import {
  authorizationHeaders,
  HiveClient,
  reconnectDelayMs,
  socketUrlOf,
  type SocketHandlers,
} from "./client.ts";

const SESSION_SETUP_COMMANDS = ["watch_chats", "prefer_image_refs"];

interface FakeSocket {
  url: string;
  token: string;
  sent: Record<string, unknown>[];
  handlers: SocketHandlers;
  isClosed: boolean;
}

function fakeHive(token = "secret") {
  const sockets: FakeSocket[] = [];
  const client = new HiveClient({
    address: "100.64.0.1",
    token,
    random: () => 0,
    openSocket: (url, token, handlers) => {
      const socket: FakeSocket = { url, token, sent: [], handlers, isClosed: false };
      sockets.push(socket);
      return {
        send: (text) => socket.sent.push(JSON.parse(text)),
        close: () => {
          socket.isClosed = true;
        },
      };
    },
  });
  const latest = () => sockets[sockets.length - 1];
  const push = (message: unknown) => latest().handlers.onMessage(JSON.stringify(message));
  const greet = () => push({ type: "hello", hive: { name: "mac", version: "0.10.0" } });
  return { client, sockets, latest, push, greet };
}

test("socketUrlOf fills scheme, default port and path", () => {
  assert.equal(socketUrlOf("100.64.0.1"), "ws://100.64.0.1:7878/ws");
  assert.equal(socketUrlOf("mac:9000"), "ws://mac:9000/ws");
  assert.equal(socketUrlOf("ws://mac.tail.ts.net/ws/"), "ws://mac.tail.ts.net:7878/ws");
  assert.equal(socketUrlOf("wss://mac.tail.ts.net"), "wss://mac.tail.ts.net/ws");
});

test("reconnect delay backs off and caps", () => {
  const ceilings = [0, 1, 2, 3, 4, 5, 6, 40].map((attempt) => reconnectDelayMs(attempt, () => 0));
  assert.deepEqual(ceilings, [500, 1000, 2000, 4000, 8000, 15000, 15000, 15000]);
});

test("reconnect delay spreads phones over the back half of each step", () => {
  assert.equal(reconnectDelayMs(5, () => 1), 7500);
  assert.equal(reconnectDelayMs(5, () => 0.5), 11250);
  assert.equal(reconnectDelayMs(0, () => 0.999), 250);
});

test("calls resolve and reject by matching result id", async () => {
  const hive = fakeHive();
  hive.client.start();
  assert.equal(hive.latest().url, "ws://100.64.0.1:7878/ws");
  assert.equal(hive.latest().token, "secret");
  hive.greet();
  assert.equal(hive.client.currentStatus(), "online");
  assert.deepEqual(hive.client.hiveIdentity(), { name: "mac", version: "0.10.0" });

  const chats = hive.client.call<string[]>("list_chats");
  const history = hive.client.call("load_chat_history", { chatId: "c1" });
  const [first, second] = hive.latest().sent.filter((message) => !SESSION_SETUP_COMMANDS.includes(String(message.cmd)));
  assert.deepEqual(second, { type: "call", id: second.id, cmd: "load_chat_history", args: { chatId: "c1" } });
  assert.notEqual(first.id, second.id);

  hive.push({ type: "result", id: second.id, ok: false, error: "no such chat" });
  hive.push({ type: "result", id: first.id, ok: true, data: ["c1"] });
  assert.deepEqual(await chats, ["c1"]);
  await assert.rejects(history, /no such chat/);
});

test("calls fail fast while offline and pending calls fail on close", async () => {
  const hive = fakeHive();
  await assert.rejects(hive.client.call("list_chats"), /not connected/);
  hive.client.start();
  hive.greet();
  const pending = hive.client.call("list_chats");
  hive.client.stop();
  await assert.rejects(pending, /closed/);
  assert.equal(hive.latest().isClosed, true);
});

test("events reach only listeners of that name until unsubscribed", () => {
  const hive = fakeHive();
  hive.client.start();
  hive.greet();
  const received: unknown[] = [];
  const unsubscribe = hive.client.on("chat-updated", (payload) => received.push(payload));
  hive.client.on("chat-event", () => assert.fail("wrong listener"));
  hive.push({ type: "event", name: "chat-updated", payload: { id: "c1" } });
  hive.push("not a message");
  unsubscribe();
  hive.push({ type: "event", name: "chat-updated", payload: { id: "c2" } });
  assert.deepEqual(received, [{ id: "c1" }]);
});

test("reconnects with backoff, resets after hello, and stops on 4401", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const hive = fakeHive();
    const statuses: string[] = [];
    hive.client.onStatusChange(() => statuses.push(hive.client.currentStatus()));
    hive.client.start();
    hive.latest().handlers.onClose(1006);
    mock.timers.tick(499);
    assert.equal(hive.sockets.length, 1);
    mock.timers.tick(1);
    assert.equal(hive.sockets.length, 2);

    hive.latest().handlers.onClose(1006);
    mock.timers.tick(999);
    assert.equal(hive.sockets.length, 2);
    mock.timers.tick(1);
    assert.equal(hive.sockets.length, 3);

    hive.greet();
    hive.latest().handlers.onClose(1006);
    mock.timers.tick(500);
    assert.equal(hive.sockets.length, 4);

    hive.sockets[0].handlers.onClose(1006);
    mock.timers.tick(20000);
    assert.equal(hive.sockets.length, 4);

    hive.latest().handlers.onClose(4401);
    mock.timers.tick(20000);
    assert.equal(hive.sockets.length, 4);
    assert.equal(hive.client.currentStatus(), "unauthorized");
    assert.deepEqual(statuses, [
      "connecting",
      "offline",
      "connecting",
      "offline",
      "connecting",
      "online",
      "offline",
      "connecting",
      "unauthorized",
    ]);
  } finally {
    mock.timers.reset();
  }
});

test("shows a restarting hive until it greets again, retrying every two seconds", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    const hive = fakeHive();
    const restarts: unknown[] = [];
    hive.client.on("hive-restarting", (payload) => restarts.push(payload));
    hive.client.start();
    hive.greet();
    hive.push({ type: "event", name: "hive-restarting", payload: { stoppedAgents: 0 } });
    assert.equal(hive.client.currentStatus(), "restarting");
    assert.deepEqual(restarts, [{ stoppedAgents: 0 }]);

    for (const attempt of [2, 3, 4, 5, 6]) {
      hive.latest().handlers.onClose(1006);
      assert.equal(hive.client.currentStatus(), "restarting");
      mock.timers.tick(1999);
      assert.equal(hive.sockets.length, attempt - 1);
      mock.timers.tick(1);
      assert.equal(hive.sockets.length, attempt);
      assert.equal(hive.client.currentStatus(), "restarting");
    }

    hive.greet();
    assert.equal(hive.client.currentStatus(), "online");
    hive.latest().handlers.onClose(1006);
    assert.equal(hive.client.currentStatus(), "offline");
  } finally {
    mock.timers.reset();
  }
});

test("stops calling a hive restarting once it has been gone two minutes", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    const hive = fakeHive();
    hive.client.start();
    hive.greet();
    hive.push({ type: "event", name: "hive-restarting", payload: { stoppedAgents: 1 } });
    mock.timers.tick(120_000);
    hive.latest().handlers.onClose(1006);
    assert.equal(hive.client.currentStatus(), "offline");
  } finally {
    mock.timers.reset();
  }
});

test("resume skips the backoff while offline but not after 4401 or while online", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const hive = fakeHive();
    hive.client.start();
    hive.greet();
    hive.client.resume();
    assert.equal(hive.sockets.length, 1);

    hive.latest().handlers.onClose(1006);
    mock.timers.tick(500);
    hive.latest().handlers.onClose(1006);
    assert.equal(hive.sockets.length, 2);
    hive.client.resume();
    assert.equal(hive.sockets.length, 3);
    assert.equal(hive.client.currentStatus(), "connecting");
    mock.timers.tick(20000);
    assert.equal(hive.sockets.length, 3);

    hive.latest().handlers.onClose(4401);
    hive.client.resume();
    mock.timers.tick(20000);
    assert.equal(hive.sockets.length, 3);
    assert.equal(hive.client.currentStatus(), "unauthorized");
  } finally {
    mock.timers.reset();
  }
});

test("sends the bearer header only when there is a token", () => {
  assert.deepEqual(authorizationHeaders("secret"), { Authorization: "Bearer secret" });
  assert.deepEqual(authorizationHeaders(""), {});
  assert.deepEqual(authorizationHeaders("  "), {});
});

test("a 4401 without a token means the hive does not let this device in", () => {
  const hive = fakeHive("");
  hive.client.start();
  assert.equal(hive.latest().token, "");
  hive.latest().handlers.onClose(4401);
  assert.equal(hive.client.currentStatus(), "notAllowed");
});

function watchCalls(socket: FakeSocket): unknown[] {
  return socket.sent.filter((message) => message.cmd === "watch_chats").map((message) => message.args);
}

test("announces watched chats on every hello and whenever the set changes", () => {
  const hive = fakeHive();
  const stopFirst = hive.client.watchChat("c1");
  hive.client.start();
  hive.greet();
  assert.deepEqual(watchCalls(hive.latest()), [{ chatIds: ["c1"] }]);

  const stopSecond = hive.client.watchChat("c1");
  const stopOther = hive.client.watchChat("c2");
  stopFirst();
  stopFirst();
  stopOther();
  assert.deepEqual(watchCalls(hive.latest()), [
    { chatIds: ["c1"] },
    { chatIds: ["c1"] },
    { chatIds: ["c1", "c2"] },
    { chatIds: ["c1", "c2"] },
    { chatIds: ["c1"] },
  ]);

  stopSecond();
  hive.latest().handlers.onClose(1006);
  hive.client.resume();
  hive.greet();
  assert.deepEqual(watchCalls(hive.latest()), [{ chatIds: [] }]);
  hive.client.stop();
});

test("the watch announcement goes out before status listeners hear the hive is online", () => {
  const hive = fakeHive();
  hive.client.watchChat("c1");
  const sentWhenOnline: number[] = [];
  hive.client.onStatusChange(() => {
    if (hive.client.currentStatus() === "online") sentWhenOnline.push(watchCalls(hive.latest()).length);
  });
  hive.client.start();
  hive.greet();
  assert.deepEqual(sentWhenOnline, [1]);
});

test("a hive without watch support still works because the refusal is ignored", async () => {
  const hive = fakeHive();
  hive.client.watchChat("c1");
  hive.client.start();
  hive.greet();
  hive.latest().sent.forEach((setup) => {
    hive.push({ type: "result", id: setup.id, ok: false, error: "not allowed remotely" });
  });
  const chats = hive.client.call<string[]>("list_chats");
  const listCall = hive.latest().sent.at(-1);
  assert.ok(listCall);
  hive.push({ type: "result", id: listCall.id, ok: true, data: [] });
  assert.deepEqual(await chats, []);
});

function viewCalls(socket: FakeSocket): unknown[] {
  return socket.sent.filter((message) => message.cmd === "view_chat").map((message) => message.args);
}

test("names the chat on screen on every hello and clears it only for the screen that set it", () => {
  const hive = fakeHive();
  hive.client.start();
  hive.greet();
  assert.deepEqual(viewCalls(hive.latest()), []);

  const leaveFirst = hive.client.viewChat("c1");
  const leaveSecond = hive.client.viewChat("c2");
  leaveFirst();
  assert.deepEqual(viewCalls(hive.latest()), [{ chatId: "c1" }, { chatId: "c2" }]);

  hive.latest().handlers.onClose(1006);
  hive.client.resume();
  hive.greet();
  assert.deepEqual(viewCalls(hive.latest()), [{ chatId: "c2" }]);

  leaveSecond();
  leaveSecond();
  assert.deepEqual(viewCalls(hive.latest()), [{ chatId: "c2" }, { chatId: null }]);
  hive.client.stop();
});

test("in the background the hive hears no chat is on screen until the app comes back", () => {
  const hive = fakeHive();
  hive.client.start();
  hive.greet();
  hive.client.viewChat("c1");
  assert.equal(hive.client.shownChatId(), "c1");

  hive.client.enterBackground();
  hive.client.enterBackground();
  assert.equal(hive.client.shownChatId(), null);
  assert.deepEqual(viewCalls(hive.latest()), [{ chatId: "c1" }, { chatId: null }]);

  hive.latest().handlers.onClose(1006);
  hive.client.resume();
  hive.greet();
  assert.deepEqual(viewCalls(hive.latest()), []);

  hive.client.enterForeground();
  hive.client.enterForeground();
  assert.equal(hive.client.shownChatId(), "c1");
  assert.deepEqual(viewCalls(hive.latest()), [{ chatId: "c1" }]);
  hive.client.stop();
});

test("suspend closes the socket without retrying and resume reconnects at once", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const hive = fakeHive();
    hive.client.start();
    hive.greet();
    const pending = hive.client.call("list_chats");
    hive.client.suspend();
    await assert.rejects(pending, /closed/);
    assert.equal(hive.sockets[0].isClosed, true);
    assert.equal(hive.client.currentStatus(), "offline");
    mock.timers.tick(60000);
    assert.equal(hive.sockets.length, 1);

    hive.client.resume();
    assert.equal(hive.sockets.length, 2);
    assert.equal(hive.client.currentStatus(), "connecting");
    hive.client.resume();
    assert.equal(hive.sockets.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test("suspend and resume leave a stopped client stopped", () => {
  const hive = fakeHive();
  hive.client.suspend();
  hive.client.resume();
  assert.equal(hive.sockets.length, 0);
  assert.equal(hive.client.currentStatus(), "offline");
});

test("asks every hive it greets for image references instead of inline image bytes", () => {
  const hive = fakeHive();
  hive.client.start();
  hive.greet();
  hive.latest().handlers.onClose(1006);
  hive.client.resume();
  hive.greet();
  const preferences = hive.sockets.map((socket) =>
    socket.sent.filter((message) => message.cmd === "prefer_image_refs"),
  );
  assert.deepEqual(
    preferences.map((sent) => sent.length),
    [1, 1],
  );
});
