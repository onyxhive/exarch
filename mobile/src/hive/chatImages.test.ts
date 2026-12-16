import assert from "node:assert/strict";
import { test } from "node:test";
import {
  imageKey,
  isCachedImageList,
  isDigestedLogo,
  isImageAttachment,
  isReferencedImage,
  logoKey,
  wholeImages,
  withImageUsed,
} from "./chatImages.ts";
import { withRecentlyUsed } from "./recentBudget.ts";

test("tells a referenced image from an inline one", () => {
  const referenced = { mediaType: "image/png", imageRef: { lineId: "u1", index: 0 } };
  const inline = { mediaType: "image/png", dataBase64: "AAAA" };
  assert.equal(isReferencedImage(referenced), true);
  assert.equal(isReferencedImage(inline), false);
  assert.equal(isReferencedImage({ imageRef: { lineId: "u1" } }), false);
  assert.equal(isImageAttachment(inline), true);
  assert.equal(isImageAttachment(referenced), false);
});

test("keys an image by its chat, transcript line and position and a logo by its digest", () => {
  assert.equal(imageKey("c1", { lineId: "u1", index: 2 }), "c1:u1:2");
  assert.equal(logoKey("96e3"), "logo:96e3");
});

test("tells a digested workspace logo from an inline one", () => {
  assert.equal(isDigestedLogo({ mediaType: "image/png", logoDigest: "96e3" }), true);
  assert.equal(isDigestedLogo({ mediaType: "image/png", dataBase64: "aGk=" }), false);
  assert.equal(isDigestedLogo(null), false);
});

test("keeps the most recently shown images and evicts the rest", () => {
  const recent = [
    { key: "a", bytes: 10 * 1024 * 1024 },
    { key: "b", bytes: 10 * 1024 * 1024 },
  ];
  const { kept, evicted } = withImageUsed(recent, { key: "c", bytes: 10 * 1024 * 1024 });
  assert.deepEqual(
    kept.map((image) => image.key),
    ["c", "a"],
  );
  assert.deepEqual(
    evicted.map((image) => image.key),
    ["b"],
  );
  assert.equal(isCachedImageList(kept), true);
  assert.equal(isCachedImageList([{ key: "a" }]), false);
});

test("a budget always keeps the entry just used and caps the entry count", () => {
  const limits = { maxEntries: 2, maxBytes: 5 };
  const huge = withRecentlyUsed([{ id: "a", bytes: 1 }], { id: "big", bytes: 50 }, (entry) => entry.id, limits);
  assert.deepEqual(
    huge.kept.map((entry) => entry.id),
    ["big"],
  );
  const many = [1, 2, 3].map((index) => ({ id: `e${index}`, bytes: 1 }));
  const capped = withRecentlyUsed(many, { id: "e1", bytes: 1 }, (entry) => entry.id, limits);
  assert.deepEqual(
    capped.kept.map((entry) => entry.id),
    ["e1", "e2"],
  );
});

test("fetches only the photos it has a reference for and keeps their order", async () => {
  const inline = { mediaType: "image/png", dataBase64: "AAAA" };
  const fetched = { mediaType: "image/png", dataBase64: "BBBB" };
  const reference = { mediaType: "image/png", imageRef: { lineId: "u1", index: 1 } };
  const asked: number[] = [];
  const load = async ({ index }: { index: number }) => {
    asked.push(index);
    return fetched;
  };
  assert.deepEqual(await wholeImages([reference, inline], load), [fetched, inline]);
  assert.deepEqual(asked, [1]);
});

test("gives no photos at all when one can't be fetched", async () => {
  const reference = { mediaType: "image/png", imageRef: { lineId: "u1", index: 0 } };
  await assert.rejects(wholeImages([reference], () => Promise.reject(new Error("offline"))));
  await assert.rejects(wholeImages([{ mediaType: "image/png" }], () => Promise.reject(new Error("unused"))));
});
