import { strict as assert } from "node:assert";
import { test } from "node:test";
import { isUpdateCheckDue } from "./appUpdateTiming.ts";

const HOUR_MS = 60 * 60_000;

test("a quick switch between apps does not check again", () => {
  assert.equal(isUpdateCheckDue(1000, 1000 + HOUR_MS - 1), false);
});

test("coming back after an hour checks again", () => {
  assert.equal(isUpdateCheckDue(1000, 1000 + HOUR_MS), true);
});

test("a clock that moved back does not stop the checks", () => {
  assert.equal(isUpdateCheckDue(10 * HOUR_MS, HOUR_MS), true);
});
