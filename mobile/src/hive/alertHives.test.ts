import assert from "node:assert/strict";
import { test } from "node:test";
import { alertHivesOf } from "./alertHives.ts";

test("hands the alert service only what it needs to reach each saved hive", () => {
  const mac = { id: "h1", name: "mac", address: "mac.tail.ts.net", token: "", lastSeen: 3 };
  const onyx = { id: "h2", name: "onyx", address: "100.64.0.2:7878", token: "secret" };
  assert.deepEqual(JSON.parse(alertHivesOf([mac, onyx])), [
    { id: "h1", name: "mac", address: "mac.tail.ts.net", token: "" },
    { id: "h2", name: "onyx", address: "100.64.0.2:7878", token: "secret" },
  ]);
  assert.equal(alertHivesOf([]), "[]");
});
