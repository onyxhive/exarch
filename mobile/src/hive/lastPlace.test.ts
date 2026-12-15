import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlace, placeToOpen, workspaceToShow } from "./lastPlace.ts";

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

const LISTED = [{ id: "first" }, { id: "second" }];

test("a machine without a remembered workspace opens its first one", () => {
  assert.equal(workspaceToShow({ workspaceId: null, listWhenOpened: LISTED }, LISTED), "first");
  assert.equal(workspaceToShow({ workspaceId: null, listWhenOpened: null }, null), null);
  assert.equal(workspaceToShow({ workspaceId: null, listWhenOpened: null }, []), null);
});

test("a workspace that a newer list no longer has gives way to the first one", () => {
  assert.equal(workspaceToShow({ workspaceId: "second", listWhenOpened: null }, LISTED), "second");
  assert.equal(workspaceToShow({ workspaceId: "gone", listWhenOpened: null }, LISTED), "first");
});

test("a workspace stays open while the machine has not listed it yet", () => {
  assert.equal(workspaceToShow({ workspaceId: "new", listWhenOpened: LISTED }, LISTED), "new");
  assert.equal(workspaceToShow({ workspaceId: "new", listWhenOpened: LISTED }, null), "new");
});
