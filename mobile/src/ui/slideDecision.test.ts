import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldClose, slideIntent, slideOutMs } from "./slideDecision.ts";

const WIDTH = 390;

test("a clear move to the right starts the slide", () => {
  assert.equal(slideIntent({ dx: 18, dy: 0, heldMs: 60 }), "start");
  assert.equal(slideIntent({ dx: 30, dy: -14, heldMs: 60 }), "start");
});

test("a small move waits for more", () => {
  assert.equal(slideIntent({ dx: 12, dy: 5, heldMs: 60 }), "wait");
});

test("an up or down move leaves the touch to the list", () => {
  assert.equal(slideIntent({ dx: 2, dy: 9, heldMs: 60 }), "fail");
  assert.equal(slideIntent({ dx: 20, dy: 12, heldMs: 60 }), "fail");
  assert.equal(slideIntent({ dx: 20, dy: -40, heldMs: 60 }), "fail");
});

test("a move to the left never starts the slide", () => {
  assert.equal(slideIntent({ dx: -9, dy: 0, heldMs: 60 }), "fail");
});

test("a move after a long press is left to the text selection", () => {
  assert.equal(slideIntent({ dx: 40, dy: 0, heldMs: 400 }), "fail");
});

test("letting go past a third of the width closes", () => {
  assert.equal(shouldClose({ distance: 130, speed: 0, width: WIDTH }), true);
  assert.equal(shouldClose({ distance: 129, speed: 0, width: WIDTH }), false);
});

test("a quick flick to the right closes early", () => {
  assert.equal(shouldClose({ distance: 40, speed: 900, width: WIDTH }), true);
  assert.equal(shouldClose({ distance: 40, speed: 300, width: WIDTH }), false);
  assert.equal(shouldClose({ distance: 10, speed: 2000, width: WIDTH }), false);
});

test("a finger moving back to the left returns from anywhere", () => {
  assert.equal(shouldClose({ distance: 300, speed: -200, width: WIDTH }), false);
});

test("the way out matches the finger speed within limits", () => {
  assert.equal(slideOutMs({ distance: 190, speed: 2000, width: WIDTH }), 225);
  assert.equal(slideOutMs({ distance: 190, speed: 9000, width: WIDTH }), 160);
  assert.equal(slideOutMs({ distance: 190, speed: 100, width: WIDTH }), 300);
  assert.equal(slideOutMs({ distance: 190, speed: 0, width: WIDTH }), 300);
});
