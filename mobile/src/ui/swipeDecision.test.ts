import assert from "node:assert/strict";
import { test } from "node:test";
import { isPastThreshold, shouldCommitSwipe } from "./swipeDecision.ts";

test("a drag past the threshold commits when let go", () => {
  assert.equal(isPastThreshold(-92), true);
  assert.equal(shouldCommitSwipe(-92, 0), true);
});

test("a drag past the threshold that is moving back does not commit", () => {
  assert.equal(shouldCommitSwipe(-120, 400), false);
});

test("a quick flick commits before the threshold", () => {
  assert.equal(shouldCommitSwipe(-40, -900), true);
  assert.equal(shouldCommitSwipe(-40, -300), false);
});

test("a tiny flick is ignored", () => {
  assert.equal(shouldCommitSwipe(-10, -2000), false);
});
