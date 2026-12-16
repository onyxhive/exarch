import assert from "node:assert/strict";
import { test } from "node:test";
import { dayStart, fullTime, shortTime, spokenSentTime } from "./messageTime.ts";

const TODAY = dayStart(new Date(2026, 11, 16, 18, 5).getTime());
const HALF_DAYS = { is24Hour: false };
const WHOLE_DAYS = { is24Hour: true };

function at(year: number, month: number, day: number, hours = 14, minutes = 32): number {
  return new Date(year, month - 1, day, hours, minutes).getTime();
}

test("shows the time alone today, then the date, then the year", () => {
  assert.equal(shortTime(at(2026, 12, 16), TODAY, HALF_DAYS), "2:32 PM");
  assert.equal(shortTime(at(2026, 12, 14), TODAY, HALF_DAYS), "Dec 14, 2:32 PM");
  assert.equal(shortTime(at(2025, 12, 16), TODAY, HALF_DAYS), "Dec 16, 2025, 2:32 PM");
});

test("follows a 12-hour or a 24-hour clock", () => {
  assert.equal(shortTime(at(2026, 12, 16, 0, 5), TODAY, HALF_DAYS), "12:05 AM");
  assert.equal(shortTime(at(2026, 12, 16, 12, 0), TODAY, HALF_DAYS), "12:00 PM");
  assert.equal(shortTime(at(2026, 12, 16, 0, 5), TODAY, WHOLE_DAYS), "00:05");
  assert.equal(shortTime(at(2026, 12, 14), TODAY, WHOLE_DAYS), "Dec 14, 14:32");
});

test("names the day in full above the menu", () => {
  assert.equal(fullTime(at(2026, 12, 16), TODAY, HALF_DAYS), "Today, 2:32 PM");
  assert.equal(fullTime(at(2026, 12, 14), TODAY, HALF_DAYS), "Mon, Dec 14, 2:32 PM");
  assert.equal(fullTime(at(2025, 12, 14), TODAY, HALF_DAYS), "Sun, Dec 14, 2025, 2:32 PM");
});

test("screen readers hear a whole sentence", () => {
  assert.equal(spokenSentTime(at(2026, 12, 16), TODAY, HALF_DAYS), "sent today at 2:32 PM");
  assert.equal(spokenSentTime(at(2026, 12, 14), TODAY, HALF_DAYS), "sent on Monday, December 14 at 2:32 PM");
  assert.equal(spokenSentTime(at(2025, 12, 14), TODAY, HALF_DAYS), "sent on December 14, 2025 at 2:32 PM");
});
