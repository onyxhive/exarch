import assert from "node:assert/strict";
import { test } from "node:test";
import { OneAtATime } from "./oneAtATime.ts";

function heldWork() {
  const finishes: ((isFine: boolean) => void)[] = [];
  const work = () =>
    new Promise<void>((resolve, reject) => {
      finishes.push((isFine) => (isFine ? resolve() : reject(new Error("offline"))));
    });
  return { finishes, work };
}

function settled(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

test("asking many times during a run leads to one more run", async () => {
  const { finishes, work } = heldWork();
  const runs = new OneAtATime(work);
  void runs.run();
  void runs.run();
  void runs.run();
  assert.equal(finishes.length, 1);
  finishes[0](true);
  await settled();
  assert.equal(finishes.length, 2);
  finishes[1](true);
  await settled();
  assert.equal(finishes.length, 2);
});

test("a failed run does not block the next one", async () => {
  const { finishes, work } = heldWork();
  const runs = new OneAtATime(work);
  void runs.run();
  finishes[0](false);
  await settled();
  void runs.run();
  assert.equal(finishes.length, 2);
});
