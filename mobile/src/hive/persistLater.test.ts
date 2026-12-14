import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { TIMEOUT_FLUSH_TIMER } from "./liveBatch.ts";
import { persistLater } from "./persistLater.ts";

const DELAY_MS = 2000;

function writerOf() {
  const written: string[] = [];
  const later = persistLater<string>({ write: (value) => written.push(value), delayMs: DELAY_MS, timer: TIMEOUT_FLUSH_TIMER });
  return { later, written };
}

test("writes only the latest value once per delay however often it changes", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { later, written } = writerOf();
    later.push("one");
    later.push("two");
    mock.timers.tick(DELAY_MS - 1);
    later.push("three");
    assert.deepEqual(written, []);
    mock.timers.tick(1);
    assert.deepEqual(written, ["three"]);
    later.push("four");
    mock.timers.tick(DELAY_MS);
    assert.deepEqual(written, ["three", "four"]);
  } finally {
    mock.timers.reset();
  }
});

test("writes at once on flush and never twice for the same change", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { later, written } = writerOf();
    later.push("turn ended");
    later.flush();
    mock.timers.tick(DELAY_MS);
    later.flush();
    assert.deepEqual(written, ["turn ended"]);
  } finally {
    mock.timers.reset();
  }
});
