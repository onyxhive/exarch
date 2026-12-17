import assert from "node:assert/strict";
import { test } from "node:test";
import type { HiveStatus } from "./client.ts";
import {
  REGISTER_PUSH,
  UNREGISTER_PUSH,
  registerWhileOnline,
  rememberRegisteredToken,
  unregisterPush,
  type RegisteringClient,
} from "./pushRegistration.ts";

const registration = { token: "ExponentPushToken[abc]", key: "a2V5" };

function fakeClient(initial: HiveStatus, answer: () => Promise<never> = () => Promise.reject(new Error("refused"))) {
  let status = initial;
  const listeners = new Set<() => void>();
  const calls: [string, Record<string, unknown>][] = [];
  const client: RegisteringClient = {
    currentStatus: () => status,
    onStatusChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    call: <T>(cmd: string, args: Record<string, unknown> = {}) => {
      calls.push([cmd, args]);
      return answer() as Promise<T>;
    },
  };
  const moveTo = (next: HiveStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };
  return { client, calls, moveTo };
}

test("registers at once with a hive that is already online, naming the hive", () => {
  const { client, calls } = fakeClient("online");
  registerWhileOnline(client, "h1", registration);
  assert.deepEqual(calls, [[REGISTER_PUSH, { ...registration, hiveId: "h1" }]]);
});

test("registers again every time the hive comes back online, until stopped", () => {
  const { client, calls, moveTo } = fakeClient("connecting");
  const stop = registerWhileOnline(client, "h1", registration);
  assert.equal(calls.length, 0);
  moveTo("online");
  moveTo("offline");
  moveTo("online");
  assert.equal(calls.length, 2);
  stop();
  moveTo("offline");
  moveTo("online");
  assert.equal(calls.length, 2);
});

test("does not ask a hive to forget the phone before the phone has a push token", async () => {
  const { client, calls } = fakeClient("online");
  await unregisterPush(client);
  assert.deepEqual(calls, []);
});

test("asks an online hive to forget this phone's push token, and skips an offline one", async () => {
  rememberRegisteredToken("ExponentPushToken[abc]");
  const online = fakeClient("online");
  await unregisterPush(online.client);
  assert.deepEqual(online.calls, [[UNREGISTER_PUSH, { token: "ExponentPushToken[abc]" }]]);
  const offline = fakeClient("offline");
  await unregisterPush(offline.client);
  await unregisterPush(undefined);
  assert.deepEqual(offline.calls, []);
});

test("stops waiting for a hive that never answers so removing it is not held up", async () => {
  rememberRegisteredToken("ExponentPushToken[abc]");
  const silent = fakeClient("online", () => new Promise<never>(() => undefined));
  await unregisterPush(silent.client, 10);
  assert.equal(silent.calls.length, 1);
});
