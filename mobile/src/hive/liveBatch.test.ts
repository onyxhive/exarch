import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveBatch, type FlushTimer } from "./liveBatch.ts";

class ManualTimer implements FlushTimer {
  pending: (() => void) | null = null;
  started = 0;

  start(flush: () => void): unknown {
    this.started += 1;
    this.pending = flush;
    return this.started;
  }

  stop(): void {
    this.pending = null;
  }

  fire(): void {
    const flush = this.pending;
    this.pending = null;
    flush?.();
  }
}

function batchOf(timer: ManualTimer) {
  const applied: string[][] = [];
  const batch = new LiveBatch<string>({
    apply: (events) => applied.push([...events]),
    canWait: (event) => event.startsWith("delta"),
    delayMs: 40,
    timer,
  });
  return { batch, applied };
}

test("holds deltas until the timer fires, then applies them together in arrival order", () => {
  const timer = new ManualTimer();
  const { batch, applied } = batchOf(timer);
  batch.push("delta 1");
  batch.push("delta 2");
  batch.push("delta 3");
  assert.deepEqual(applied, []);
  assert.equal(timer.started, 1);
  timer.fire();
  assert.deepEqual(applied, [["delta 1", "delta 2", "delta 3"]]);
});

test("applies a final message at once, after the deltas queued before it", () => {
  const timer = new ManualTimer();
  const { batch, applied } = batchOf(timer);
  batch.push("delta 1");
  batch.push("text final");
  assert.deepEqual(applied, [["delta 1", "text final"]]);
  assert.equal(timer.pending, null);
  timer.fire();
  assert.deepEqual(applied, [["delta 1", "text final"]]);
});

test("starts a fresh timer for deltas after a flush", () => {
  const timer = new ManualTimer();
  const { batch, applied } = batchOf(timer);
  batch.push("delta 1");
  timer.fire();
  batch.push("delta 2");
  assert.equal(timer.started, 2);
  batch.flush();
  assert.deepEqual(applied, [["delta 1"], ["delta 2"]]);
});

test("drops queued events on discard and never applies an empty batch", () => {
  const timer = new ManualTimer();
  const { batch, applied } = batchOf(timer);
  batch.push("delta 1");
  batch.discard();
  assert.equal(timer.pending, null);
  batch.flush();
  assert.deepEqual(applied, []);
});
