import assert from "node:assert/strict";
import { test } from "node:test";
import { menuHeightOf, placeMenu, type MenuSpace } from "./menuPlacement.ts";

const PHONE: MenuSpace = { width: 400, height: 800, keyboardHeight: 0, menuHeight: 156 };

test("a button on the right opens a menu below it, lined up with its right edge", () => {
  const placed = placeMenu({ x: 342, y: 50, width: 46, height: 46 }, PHONE);
  assert.equal(placed.right, 12);
  assert.equal(placed.left, undefined);
  assert.equal(placed.top, 104);
});

test("a button on the left lines up with its left edge and stays off the screen edge", () => {
  assert.equal(placeMenu({ x: 2, y: 50, width: 46, height: 46 }, PHONE).left, 10);
});

test("a menu never runs past the far edge", () => {
  const placed = placeMenu({ x: 190, y: 50, width: 10, height: 46 }, PHONE);
  assert.equal(placed.left, 182);
  assert.equal(placed.maxWidth, 208);
});

test("a menu opens above when the keyboard leaves no room below", () => {
  const placed = placeMenu({ x: 20, y: 440, width: 46, height: 46 }, { ...PHONE, keyboardHeight: 280 });
  assert.equal(placed.isBelow, false);
  assert.equal(placed.bottom, 368);
});

test("a menu that fits nowhere takes the larger side and scrolls", () => {
  const placed = placeMenu({ x: 20, y: 100, width: 46, height: 46 }, { ...PHONE, menuHeight: 2000 });
  assert.equal(placed.isBelow, true);
  assert.equal(placed.maxHeight, 626);
});

test("counts the header in the height of a menu", () => {
  assert.equal(menuHeightOf({ itemCount: 2, hasHeader: false }), 108);
  assert.equal(menuHeightOf({ itemCount: 2, hasHeader: true }), 144);
});

test("a menu for something taller than the screen covers its end", () => {
  const placed = placeMenu({ x: 60, y: -200, width: 320, height: 1200 }, { ...PHONE, keyboardHeight: 280 });
  assert.equal(placed.isBelow, true);
  assert.equal(placed.top, 344);
  assert.equal(placed.maxHeight, 156);
});
