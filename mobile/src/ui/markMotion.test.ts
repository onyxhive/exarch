import assert from "node:assert/strict";
import { test } from "node:test";
import { A_STROKE, settleOf, strokeOffset, WHOLE_PHASE, WORKING_LOOP_MS, X_STROKE } from "./markMotion.ts";

const linear = (portion: number) => portion;

test("both strokes are fully drawn at the whole phase", () => {
  assert.equal(strokeOffset(WHOLE_PHASE, X_STROKE, linear), 0);
  assert.equal(strokeOffset(WHOLE_PHASE + 3, A_STROKE, linear), 0);
});

test("a stroke draws in, then leaves the other way", () => {
  assert.equal(strokeOffset(0, X_STROKE, linear), X_STROKE.length);
  assert.ok(strokeOffset(0.11, X_STROKE, linear) > 0);
  assert.ok(strokeOffset(0.7, X_STROKE, linear) < 0);
  assert.equal(strokeOffset(0.9, X_STROKE, linear), -X_STROKE.length);
});

test("the second stroke wraps around the start of the loop", () => {
  assert.ok(strokeOffset(0.05, A_STROKE, linear) < 0);
});

test("settling finishes the loop at the next whole mark", () => {
  const settled = settleOf(1.3);
  assert.ok(Math.abs(settled.progress - 1.52) < 1e-9);
  assert.ok(Math.abs(settled.durationMs - 0.22 * WORKING_LOOP_MS) < 1e-6);
});

test("a long remainder plays faster", () => {
  const settled = settleOf(0.6);
  assert.ok(Math.abs(settled.progress - 1.52) < 1e-9);
  assert.ok(settled.durationMs < 0.92 * WORKING_LOOP_MS);
});

test("a mark that is already whole settles at once", () => {
  assert.ok(Math.abs(settleOf(WHOLE_PHASE).durationMs) < 1e-6);
});
