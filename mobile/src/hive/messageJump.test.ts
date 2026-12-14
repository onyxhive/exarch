import assert from "node:assert/strict";
import { test } from "node:test";
import { itemIdFor, lineItemId } from "../../../src/feedItemIds.ts";
import { jumpStep, MAX_JUMP_PAGES, type JumpStep } from "./messageJump.ts";

interface Identified {
  id: string;
}

const IDLE = { isLoading: false, hasOlder: true };

function linesItems(lineIds: string[]): Identified[] {
  return lineIds.map((lineId) => ({ id: lineItemId(lineId) }));
}

function searchThroughPages(pages: string[][], lineId: string): { steps: JumpStep["kind"][]; pagesLoaded: number } {
  const remaining = [...pages];
  let items = linesItems(remaining.shift() ?? []);
  let pagesLoaded = 0;
  const steps: JumpStep["kind"][] = [];
  for (;;) {
    const history = { isLoading: false, hasOlder: remaining.length > 0 };
    const step = jumpStep({ lineId, items, pagesLoaded, history });
    steps.push(step.kind);
    if (step.kind !== "loadOlder") return { steps, pagesLoaded };
    pagesLoaded += 1;
    items = [...linesItems(remaining.shift() ?? []), ...items];
  }
}

test("gives an item from a transcript line the same id every time the history is replayed", () => {
  const first = itemIdFor([], "uuid-1");
  const second = itemIdFor([{ id: "line-other" }], "uuid-1");
  assert.equal(first, lineItemId("uuid-1"));
  assert.equal(second, first);
});

test("falls back to a fresh id for live items without a line", () => {
  const first = itemIdFor([], undefined);
  const second = itemIdFor([], undefined);
  assert.notEqual(first, second);
  assert.ok(!first.startsWith(lineItemId("")));
});

test("keeps ids unique when one line makes a second item", () => {
  const taken = itemIdFor([], "uuid-2");
  const next = itemIdFor([{ id: taken }], "uuid-2");
  assert.notEqual(next, taken);
});

test("finds a message already on screen without loading more", () => {
  const step = jumpStep({ lineId: "b", items: linesItems(["a", "b"]), pagesLoaded: 0, history: IDLE });
  assert.deepEqual(step, { kind: "found", itemId: lineItemId("b") });
});

test("waits while a page is loading", () => {
  const history = { isLoading: true, hasOlder: true };
  assert.equal(jumpStep({ lineId: "b", items: linesItems(["b"]), pagesLoaded: 0, history }).kind, "wait");
});

test("loads older pages until the message shows up", () => {
  const pages = [["e", "f"], ["c", "d"], ["a", "b"]];
  const { steps, pagesLoaded } = searchThroughPages(pages, "a");
  assert.deepEqual(steps, ["loadOlder", "loadOlder", "found"]);
  assert.equal(pagesLoaded, 2);
});

test("gives up when the history runs out", () => {
  const { steps } = searchThroughPages([["c"], ["b"]], "gone");
  assert.deepEqual(steps, ["loadOlder", "missing"]);
});

test("gives up after the page cap even when older pages remain", () => {
  const pages = Array.from({ length: MAX_JUMP_PAGES + 5 }, (_, page) => [`line-${page}`]);
  const { steps, pagesLoaded } = searchThroughPages(pages, "gone");
  assert.equal(pagesLoaded, MAX_JUMP_PAGES);
  assert.equal(steps.at(-1), "missing");
});
