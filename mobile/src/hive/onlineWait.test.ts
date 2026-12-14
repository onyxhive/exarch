import assert from "node:assert/strict";
import { test } from "node:test";
import type { HiveStatus } from "./client.ts";
import { whenOnline, type StatusSource } from "./onlineWait.ts";

function machineIn(initial: HiveStatus) {
  let status = initial;
  const listeners = new Set<() => void>();
  const client: StatusSource = {
    currentStatus: () => status,
    onStatusChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const become = (next: HiveStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };
  return { client, become, listenerCount: () => listeners.size };
}

test("answers at once for a machine already online", async () => {
  assert.equal(await whenOnline(machineIn("online").client, 10), true);
});

test("waits for a reconnecting machine to come back", async () => {
  const machine = machineIn("connecting");
  const waiting = whenOnline(machine.client, 1000);
  machine.become("offline");
  machine.become("online");
  assert.equal(await waiting, true);
  assert.equal(machine.listenerCount(), 0);
});

test("gives up when the machine stays away", async () => {
  const machine = machineIn("offline");
  assert.equal(await whenOnline(machine.client, 5), false);
  assert.equal(machine.listenerCount(), 0);
});
