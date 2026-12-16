import assert from "node:assert/strict";
import { test } from "node:test";
import type { Notice } from "@/hive/notices";
import { canBeCleared, noticeRows, placeOfNotice, withNewKeys } from "./noticeRows.ts";

const NONE: ReadonlySet<string> = new Set();

function notice(key: string, isNew: boolean): Notice {
  return { key, isNew } as Notice;
}

test("new notices come first under their own heading", () => {
  const notices = [notice("a", false), notice("b", true), notice("c", false)];
  const rows = noticeRows(notices, withNewKeys(NONE, notices));
  assert.deepEqual(rows.map(({ key }) => key), ["heading:new", "b", "heading:earlier", "a", "c"]);
});

test("headings only show when there is something to tell apart", () => {
  const seen = [notice("a", false)];
  assert.deepEqual(noticeRows(seen, NONE).map(({ key }) => key), ["a"]);
  const fresh = [notice("a", true)];
  assert.deepEqual(noticeRows(fresh, withNewKeys(NONE, fresh)).map(({ key }) => key), ["heading:new", "a"]);
  assert.deepEqual(noticeRows([], NONE), []);
});

test("a notice that was opened keeps its place until the page closes", () => {
  const before = [notice("a", true), notice("b", true), notice("c", false)];
  const newKeys = withNewKeys(NONE, before);
  const after = [notice("a", true), notice("b", false), notice("c", false)];
  const keysBefore = noticeRows(before, newKeys).map(({ key }) => key);
  assert.deepEqual(noticeRows(after, withNewKeys(newKeys, after)).map(({ key }) => key), keysBefore);
});

test("nothing new leaves the known keys untouched", () => {
  const known = new Set(["a"]);
  assert.equal(withNewKeys(known, [notice("a", true), notice("b", false)]), known);
});

test("the machine is named only when there are several", () => {
  const where = { workspaceName: "Lyxa", machineName: "studio-mac" };
  assert.equal(placeOfNotice(where, false), "Lyxa");
  assert.equal(placeOfNotice(where, true), "Lyxa · studio-mac");
  assert.equal(placeOfNotice({ ...where, workspaceName: null }, false), "");
});

test("only chats that wait for nothing can be cleared", () => {
  assert.deepEqual(
    (["approval", "question", "finished", "failed"] as const).map((reason) => canBeCleared({ reason })),
    [false, false, true, true],
  );
});
