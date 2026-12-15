import assert from "node:assert/strict";
import { test } from "node:test";
import { ageNote, checkedLabel, isOldReading, isUsageCosts, isUsageReport } from "./usageReadings.ts";

const MINUTE_MS = 60_000;
const NOON = new Date(2026, 11, 15, 12).getTime();
const SPEND = { costUsd: 1 };
const ACCOUNT = { command: "claude", today: SPEND, week: SPEND, month: SPEND };
const COSTS = { generatedAt: NOON, todayStartsAt: 0, accounts: [ACCOUNT], topChats: [], unpricedModels: [] };
const USAGE = { hasPlanLimits: true, session: { utilization: 3, resetsAt: null }, week: null, modelWeeks: [] };

test("saved spend is used only when every account has its numbers", () => {
  assert.equal(isUsageCosts(COSTS), true);
  assert.equal(isUsageCosts({ ...COSTS, accounts: [{ command: "claude", today: SPEND }] }), false);
  assert.equal(isUsageCosts({ ...COSTS, generatedAt: undefined }), false);
  assert.equal(isUsageCosts(null), false);
});

test("saved plan limits are used only when their shape still fits", () => {
  assert.equal(isUsageReport({ command: "claude", updatedAt: NOON, usage: USAGE }), true);
  assert.equal(isUsageReport({ command: "claude", updatedAt: NOON, usage: { ...USAGE, session: 3 } }), false);
  assert.equal(isUsageReport({ command: "claude", updatedAt: NOON }), false);
});

test("a reading is old after ten minutes", () => {
  assert.equal(isOldReading(NOON, NOON + 9 * MINUTE_MS), false);
  assert.equal(isOldReading(NOON, NOON + 11 * MINUTE_MS), true);
});

test("the label names the day once the reading is from another day", () => {
  const sameDay = checkedLabel(NOON, NOON + MINUTE_MS);
  const nextDay = checkedLabel(NOON, NOON + 24 * 60 * MINUTE_MS);
  assert.notEqual(sameDay, nextDay);
  assert.match(nextDay, /15/);
});

test("a reading tells its age when it is old or its refresh failed", () => {
  const soon = NOON + MINUTE_MS;
  const later = NOON + 11 * MINUTE_MS;
  assert.equal(ageNote(NOON, soon, false), null);
  assert.equal(ageNote(NOON, soon, true), checkedLabel(NOON, soon));
  assert.equal(ageNote(NOON, later, false), checkedLabel(NOON, later));
});
