import assert from "node:assert/strict";
import { test } from "node:test";
import type { HiveStatus } from "./client.ts";
import { REGISTER_PUSH, registerWhileOnline, type RegisteringClient } from "./pushRegistration.ts";

const registration = { token: "ExponentPushToken[abc]", key: "a2V5" };

function fakeClient(initial: HiveStatus) {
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
      return Promise.reject<T>(new Error("not allowed remotely"));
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
