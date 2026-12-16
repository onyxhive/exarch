import assert from "node:assert/strict";
import { test } from "node:test";
import { wheelIntent, wheelPosition, wheelStop } from "./wheelDecision.ts";

const ROW = { rowHeight: 40, count: 5, touchMs: 600 };

test("a clear move up or down starts the wheel", () => {
  assert.equal(wheelIntent({ dx: 0, dy: -8, heldMs: 40 }), "start");
  assert.equal(wheelIntent({ dx: 6, dy: 12, heldMs: 40 }), "start");
});

test("a small move waits, so a tap stays a tap", () => {
  assert.equal(wheelIntent({ dx: 3, dy: -5, heldMs: 40 }), "wait");
});

test("a sideways move is left alone", () => {
  assert.equal(wheelIntent({ dx: 12, dy: 4, heldMs: 40 }), "fail");
  assert.equal(wheelIntent({ dx: -20, dy: 14, heldMs: 40 }), "fail");
});

test("a finger that rests first is a hold, not a swipe", () => {
  assert.equal(wheelIntent({ dx: 0, dy: -30, heldMs: 400 }), "fail");
});

test("the name follows the finger one to one between neighbours", () => {
  assert.equal(wheelPosition({ start: 2, moved: 0.5, base: 2, count: 5 }), 2.5);
  assert.equal(wheelPosition({ start: 2, moved: -1, base: 2, count: 5 }), 1);
});

test("one swipe never runs past the next name", () => {
  const far = wheelPosition({ start: 2, moved: 9, base: 2, count: 5 });
  assert.ok(far > 3 && far < 3.5);
});

test("both ends resist more the further the finger goes", () => {
  const near = wheelPosition({ start: 0, moved: -0.5, base: 0, count: 5 });
  const far = wheelPosition({ start: 0, moved: -5, base: 0, count: 5 });
  assert.ok(near < 0 && near > -0.25);
  assert.ok(far < near && far > -0.5);
  assert.ok(wheelPosition({ start: 4, moved: 5, base: 4, count: 5 }) < 4.5);
});

test("letting go far enough turns to the neighbour", () => {
  assert.equal(wheelStop({ ...ROW, distance: 16, speed: 0, base: 2 }), 3);
  assert.equal(wheelStop({ ...ROW, distance: -16, speed: 0, base: 2 }), 1);
  assert.equal(wheelStop({ ...ROW, distance: 15, speed: 0, base: 2 }), 2);
});

test("a short flick is enough", () => {
  assert.equal(wheelStop({ ...ROW, distance: 5, speed: 600, base: 2 }), 3);
  assert.equal(wheelStop({ ...ROW, distance: -5, speed: -600, base: 2 }), 1);
  assert.equal(wheelStop({ ...ROW, distance: 5, speed: 100, base: 2 }), 2);
});

test("a quick touch turns even when the speed reads low", () => {
  assert.equal(wheelStop({ ...ROW, touchMs: 90, distance: 6, speed: 0, base: 2 }), 3);
  assert.equal(wheelStop({ ...ROW, touchMs: 90, distance: 2, speed: 0, base: 2 }), 2);
});

test("a finger that turns back keeps the workspace", () => {
  assert.equal(wheelStop({ ...ROW, distance: 34, speed: -400, base: 2 }), 2);
});

test("there is nothing past either end", () => {
  assert.equal(wheelStop({ ...ROW, distance: -60, speed: -900, base: 0 }), 0);
  assert.equal(wheelStop({ ...ROW, distance: 60, speed: 900, base: 4 }), 4);
});

test("fast swipes count from where the last one was going", () => {
  const first = wheelStop({ ...ROW, distance: 20, speed: 900, base: 0 });
  const second = wheelStop({ ...ROW, distance: 20, speed: 900, base: first });
  const third = wheelStop({ ...ROW, distance: 20, speed: 900, base: second });
  assert.equal(third, 3);
  const midway = wheelPosition({ start: first - 0.6, moved: 0.2, base: first, count: 5 });
  assert.ok(Math.abs(midway - 0.6) < 1e-9);
});
