import assert from "node:assert/strict";
import { test } from "node:test";
import { RecentMap } from "./recentMap.ts";

function filled(limits: { maxEntries: number; maxBytes: number }, ...keys: string[]): RecentMap<string> {
  const map = new RecentMap<string>(limits);
  keys.forEach((key) => map.keep({ key, value: `value of ${key}`, bytes: 10 }));
  return map;
}

test("drops the entry kept longest ago when there are too many", () => {
  const map = filled({ maxEntries: 2, maxBytes: 100 }, "a", "b", "a", "c");
  assert.equal(map.get("b"), undefined);
  assert.equal(map.get("a"), "value of a");
  assert.equal(map.get("c"), "value of c");
});

test("drops the oldest entries when they take too much room", () => {
  const map = filled({ maxEntries: 10, maxBytes: 25 }, "a", "b", "c");
  assert.equal(map.get("a"), undefined);
  assert.equal(map.get("b"), "value of b");
});

test("forgets only the entries that belong to a removed machine", () => {
  const map = filled({ maxEntries: 10, maxBytes: 100 }, "mac:1", "server:1");
  map.forget((key) => key.startsWith("mac:"));
  assert.equal(map.get("mac:1"), undefined);
  assert.equal(map.get("server:1"), "value of server:1");
});
