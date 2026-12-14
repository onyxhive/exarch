import assert from "node:assert/strict";
import { test } from "node:test";
import { LoadBuffer, LoadedHistory, type LineEvent } from "./loadBuffer.ts";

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

test("knows the live events the loaded history already holds", () => {
  const history: LineEvent[] = [
    { kind: "userText", text: "hi", images: [], lineId: "u1" },
    { kind: "text", messageId: "m1", text: "ok", lineId: "a1" },
    { kind: "toolFinished", toolUseId: "t1", isError: false, lineId: "u2" },
  ];
  const loaded = new LoadedHistory();
  loaded.record(history);

  assert.equal(loaded.contains({ kind: "text", messageId: "m1", text: "ok", lineId: "a1" }), true);
  assert.equal(loaded.contains({ kind: "textDelta", messageId: "m1", index: 0, text: "o" }), true);
  assert.equal(loaded.contains({ kind: "toolFinished", toolUseId: "t1", isError: false, lineId: "u2" }), true);
  assert.equal(loaded.contains({ kind: "text", messageId: "m1", text: "more", lineId: "a2" }), false);
  assert.equal(loaded.contains({ kind: "textDelta", messageId: "m2", index: 0, text: "n" }), false);
  assert.equal(loaded.contains({ kind: "turnEnded", isError: false, costUsd: null, message: null }), false);

  loaded.record([]);
  assert.equal(loaded.contains({ kind: "text", messageId: "m1", text: "ok", lineId: "a1" }), false);
});

test("never mistakes answers or interrupts for history, so every device applies them", () => {
  const loaded = new LoadedHistory();
  loaded.record([{ kind: "userText", text: "hi", images: [], lineId: "u1" }]);

  assert.equal(loaded.contains({ kind: "userText", text: "hi", images: [], lineId: "u1" }), true);
  assert.equal(loaded.contains({ kind: "permissionDecided", requestId: "r1", decision: "deny" }), false);
  assert.equal(loaded.contains({ kind: "questionAnswered", requestId: "r2", answers: { "Color?": "Blue" } }), false);
  assert.equal(loaded.contains({ kind: "interrupted" }), false);
});
