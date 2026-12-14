import assert from "node:assert/strict";
import { test } from "node:test";
import { LoadBuffer } from "./loadBuffer.ts";

test("holds items only between begin and end, keeping arrival order", () => {
  const buffer = new LoadBuffer<string>();
  buffer.hold("before");
  assert.equal(buffer.isHolding(), false);
  assert.deepEqual(buffer.heldItems(), []);

  buffer.begin();
  buffer.hold("first");
  buffer.hold("second");
  assert.equal(buffer.isHolding(), true);
  const held = buffer.heldItems();
  buffer.end();
  assert.deepEqual(held, ["first", "second"]);

  buffer.hold("after");
  assert.equal(buffer.isHolding(), false);
  assert.deepEqual(buffer.heldItems(), []);

  buffer.begin();
  assert.deepEqual(buffer.heldItems(), []);
});
