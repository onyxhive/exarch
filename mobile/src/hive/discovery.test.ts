import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hostOf,
  isSameMachine,
  machineStateOf,
  mergeMachines,
  parseMachines,
  probeResultOfClose,
  type TailnetMachine,
} from "./discovery.ts";

const macbookMachine: TailnetMachine = {
  name: "MacBook",
  dnsName: "my-macbook.tail.ts.net",
  ip: "100.69.0.1",
  os: "macOS",
  online: true,
  tags: [],
};
const macbook = { ...macbookMachine, isSelf: true };

function machine(overrides: Partial<TailnetMachine>): TailnetMachine {
  return { ...macbookMachine, ...overrides };
}

test("parses machines and skips malformed entries and phones", () => {
  const parsed = parseMachines([
    macbook,
    { name: "exarch", dnsName: "Exarch.tail.ts.net", ip: "100.75.0.2", os: "linux", online: true, tags: ["tag:agent", 3] },
    { name: "v6 only", dnsName: "v6.tail.ts.net", ip: null, os: "linux", online: false, tags: null },
    { name: "phone", dnsName: "phone.tail.ts.net", ip: "100.85.0.3", os: "android", online: true, tags: [] },
    { name: "no dns", dnsName: "", os: "linux", online: true },
    { name: "bad online", dnsName: "x.tail.ts.net", os: "linux", online: "yes" },
    { name: "bad ip", dnsName: "y.tail.ts.net", ip: 7, os: "linux", online: true },
    null,
    "machine",
  ]);
  assert.deepEqual(parsed, [
    machine({}),
    machine({ name: "exarch", dnsName: "exarch.tail.ts.net", ip: "100.75.0.2", os: "linux", tags: ["tag:agent"] }),
    machine({ name: "v6 only", dnsName: "v6.tail.ts.net", ip: null, os: "linux", online: false }),
  ]);
  assert.deepEqual(parseMachines({ machines: [] }), []);
});

test("merges lists from every hive, one entry per dns name, online wins", () => {
  const offlineMini = machine({ name: "Mac mini", dnsName: "mini.tail.ts.net", online: false });
  const onlineMini = machine({ name: "Mac mini", dnsName: "mini.tail.ts.net", online: true });
  const exarch = machine({ name: "exarch", dnsName: "exarch.tail.ts.net" });
  const merged = mergeMachines([[machine({}), offlineMini], [exarch, onlineMini, machine({})], []]);
  assert.deepEqual(merged, [exarch, onlineMini, machine({})]);
});

test("matches a saved address to its machine by full name, short name or ip", () => {
  const macbookMachine = machine({});
  assert.equal(hostOf("ws://My-MacBook.tail.ts.net:7878/ws"), "my-macbook.tail.ts.net");
  assert.ok(isSameMachine("my-macbook", macbookMachine));
  assert.ok(isSameMachine("my-macbook.tail.ts.net.", macbookMachine));
  assert.ok(isSameMachine("100.69.0.1:7878", macbookMachine));
  assert.ok(!isSameMachine("my-macbook-2", macbookMachine));
  assert.ok(!isSameMachine("exarch.tail.ts.net", macbookMachine));
});

test("turns probe results into row states", () => {
  assert.equal(probeResultOfClose(4401), "needsToken");
  assert.equal(probeResultOfClose(1006), "noHive");
  assert.equal(machineStateOf(machine({ online: false }), "hive"), "offline");
  assert.equal(machineStateOf(machine({}), undefined), "checking");
  assert.equal(machineStateOf(machine({}), "hive"), "hive");
  assert.equal(machineStateOf(machine({}), "needsToken"), "needsToken");
  assert.equal(machineStateOf(machine({}), "noHive"), "noHive");
});
