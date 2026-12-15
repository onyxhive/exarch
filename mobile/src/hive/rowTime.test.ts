import assert from "node:assert/strict";
import { test } from "node:test";
import { rowTime, spokenTime } from "./rowTime.ts";

const NOW = new Date(2026, 11, 15, 12, 0).getTime();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test("recent chats show minutes and hours", () => {
  assert.equal(rowTime(NOW - 20_000, NOW), "now");
  assert.equal(rowTime(NOW + 5_000, NOW), "now");
  assert.equal(rowTime(NOW - 41 * MINUTE, NOW), "41m");
  assert.equal(rowTime(NOW - 5 * HOUR, NOW), "5h");
});

test("older chats show the weekday, then the date", () => {
  assert.equal(rowTime(NOW - DAY, NOW), "Mon");
  assert.equal(rowTime(NOW - 12 * DAY, NOW), "Dec 3");
});

test("screen readers hear whole words", () => {
  assert.equal(spokenTime(NOW - 1 * MINUTE, NOW), "1 minute ago");
  assert.equal(spokenTime(NOW - 5 * HOUR, NOW), "5 hours ago");
  assert.equal(spokenTime(NOW - DAY, NOW), "on Monday");
});
