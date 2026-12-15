import assert from "node:assert/strict";
import { test } from "node:test";
import { DraftShelf } from "./draftShelf.ts";

function shelfOver(stored: Map<string, string>): DraftShelf {
  return new DraftShelf({
    read: (key) => stored.get(key) ?? null,
    write: (key, text) => stored.set(key, text),
    forget: (key) => stored.delete(key),
  });
}

test("a saved draft comes back after a restart, per chat", () => {
  const stored = new Map<string, string>();
  const shelf = shelfOver(stored);
  shelf.keep("c1", "half a thought");
  shelf.save("c1");
  assert.equal(shelfOver(stored).draftFor("c1"), "half a thought");
  assert.equal(shelfOver(stored).draftFor("c2"), "");
});

test("a draft is readable before it is saved", () => {
  const shelf = shelfOver(new Map());
  shelf.keep("c1", "typing");
  assert.equal(shelf.draftFor("c1"), "typing");
});

test("sending clears the stored draft", () => {
  const stored = new Map([["c1", "old"]]);
  const shelf = shelfOver(stored);
  shelf.keep("c1", "");
  shelf.save("c1");
  assert.equal(shelf.draftFor("c1"), "");
  assert.equal(stored.has("c1"), false);
});
