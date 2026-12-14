import assert from "node:assert/strict";
import { test } from "node:test";
import { withItemMoved } from "./workspaceOrder.ts";

test("moves an item one step up or down", () => {
  assert.deepEqual(withItemMoved(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  assert.deepEqual(withItemMoved(["a", "b", "c"], 1, 1), ["a", "c", "b"]);
});

test("keeps the order when the move would leave the list", () => {
  assert.deepEqual(withItemMoved(["a", "b"], 0, -1), ["a", "b"]);
  assert.deepEqual(withItemMoved(["a", "b"], 1, 1), ["a", "b"]);
  assert.deepEqual(withItemMoved(["a", "b"], 5, -1), ["a", "b"]);
});

test("leaves the given list untouched", () => {
  const original = ["a", "b"];
  withItemMoved(original, 0, 1);
  assert.deepEqual(original, ["a", "b"]);
});
