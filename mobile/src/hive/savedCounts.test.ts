import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatCounts } from "./board.ts";
import { countsFrom, isStoredCounts, NO_COUNTS, withCounted } from "./savedCounts.ts";
import { isOldReading } from "./usageReadings.ts";

const COUNTS: ChatCounts = { permission: 1, question: 0, review: 2, running: 0, failed: 0, done: 4 };
const YESTERDAY = new Date(2026, 11, 14, 12).getTime();
const TODAY = new Date(2026, 11, 15, 12).getTime();

test("counting one workspace leaves the time of the others alone", () => {
  const known = withCounted(NO_COUNTS, new Map([["a/", COUNTS], ["b/", COUNTS]]), YESTERDAY);
  const latest = withCounted(known, new Map([["a/", { ...COUNTS, running: 1 }]]), TODAY);
  assert.deepEqual(latest.get("a/"), { counts: { ...COUNTS, running: 1 }, countedAt: TODAY });
  assert.deepEqual(latest.get("b/"), { counts: COUNTS, countedAt: YESTERDAY });
});

test("equal counts keep their object so their row is not drawn again", () => {
  const known = withCounted(NO_COUNTS, new Map([["a/", COUNTS]]), YESTERDAY);
  const latest = withCounted(known, new Map([["a/", { ...COUNTS }]]), TODAY);
  assert.equal(latest.get("a/")?.counts, COUNTS);
  assert.equal(latest.get("a/")?.countedAt, TODAY);
});

test("saved counts come back with their times", () => {
  const known = withCounted(NO_COUNTS, new Map([["a/", COUNTS]]), YESTERDAY);
  const stored: unknown = JSON.parse(JSON.stringify([...known]));
  assert.ok(isStoredCounts(stored));
  assert.deepEqual(countsFrom(stored), known);
});

test("counts saved by the version with one shared time are kept but old", () => {
  const stored: unknown = { countedAt: TODAY, entries: [["a/", COUNTS]] };
  assert.ok(isStoredCounts(stored));
  const saved = countsFrom(stored).get("a/");
  assert.equal(saved?.counts, COUNTS);
  assert.equal(isOldReading(saved?.countedAt ?? TODAY, TODAY), true);
});

test("broken saved counts are refused", () => {
  assert.equal(isStoredCounts(null), false);
  assert.equal(isStoredCounts({ countedAt: TODAY }), false);
  assert.equal(isStoredCounts([["a/", COUNTS]]), false);
  assert.equal(isStoredCounts([["a/", { counts: { permission: 1 }, countedAt: TODAY }]]), false);
});
