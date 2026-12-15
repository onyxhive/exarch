import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlace, placeToOpen } from "./lastPlace.ts";

const HIVES = [{ id: "studio" }, { id: "server" }];

test("opens the last machine and workspace again", () => {
  const last = { hiveId: "server", workspaceId: "w1" };
  assert.deepEqual(placeToOpen(last, HIVES), last);
});

test("falls back to the first machine when the last one was removed or never set", () => {
  const first = { hiveId: "studio", workspaceId: null };
  assert.deepEqual(placeToOpen({ hiveId: "gone", workspaceId: "w1" }, HIVES), first);
  assert.deepEqual(placeToOpen(null, HIVES), first);
});

test("has nowhere to open without machines", () => {
  assert.equal(placeToOpen(null, []), null);
});

test("rejects a damaged saved place", () => {
  assert.equal(isPlace({ hiveId: "studio", workspaceId: null }), true);
  assert.equal(isPlace({ hiveId: "studio" }), false);
  assert.equal(isPlace(null), false);
});
