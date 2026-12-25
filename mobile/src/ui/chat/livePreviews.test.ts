import assert from "node:assert/strict";
import { test } from "node:test";
import { LivePreviews, nextLive } from "./livePreviews.ts";

test("keeps at most two pages live and lets the ones already open stay", () => {
  assert.deepEqual(nextLive([], ["a", "b", "c"]), ["a", "b"]);
  assert.deepEqual(nextLive(["b", "c"], ["a", "b", "c"]), ["b", "c"]);
  assert.deepEqual(nextLive(["a", "b"], ["b", "c", "d"]), ["b", "c"]);
  assert.deepEqual(nextLive(["a", "b"], []), []);
});

test("tells the cards only when the live pages change", () => {
  const previews = new LivePreviews();
  let changes = 0;
  const stop = previews.subscribe(() => {
    changes += 1;
  });
  previews.showing([]);
  previews.showing(["a"]);
  previews.showing(["a"]);
  assert.equal(previews.isLive("a"), true);
  previews.showing([]);
  assert.equal(previews.isLive("a"), false);
  assert.equal(changes, 2);
  stop();
  previews.showing(["b"]);
  assert.equal(changes, 2);
});
