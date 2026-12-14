import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImageAttachment } from "@desktop/types";
import { admitPhotos, downscaleTarget, MAX_PHOTO_SIDE, MAX_PHOTO_UPLOAD_BYTES, photosLeft } from "./photoLimits.ts";

const BASE64_CHARS_PER_BYTE = 4 / 3;

function photoOfBytes(bytes: number): ImageAttachment {
  return { mediaType: "image/jpeg", dataBase64: "A".repeat(Math.ceil(bytes * BASE64_CHARS_PER_BYTE)) };
}

test("shrinks only photos whose longest side is over the limit and keeps their shape", () => {
  assert.equal(downscaleTarget({ width: 1200, height: 800 }), null);
  assert.equal(downscaleTarget({ width: MAX_PHOTO_SIDE, height: MAX_PHOTO_SIDE }), null);
  assert.deepEqual(downscaleTarget({ width: 4032, height: 3024 }), { width: MAX_PHOTO_SIDE });
  assert.deepEqual(downscaleTarget({ width: 1179, height: 2556 }), { height: MAX_PHOTO_SIDE });
});

test("admits photos up to ten per message and says why it stopped", () => {
  const nine = Array.from({ length: 9 }, () => photoOfBytes(10));
  const admission = admitPhotos(nine, [photoOfBytes(10), photoOfBytes(10)]);
  assert.equal(admission.admitted.length, 1);
  assert.match(admission.problem ?? "", /up to 10 photos/);
  assert.equal(photosLeft([...nine, ...admission.admitted]), 0);
  assert.equal(photosLeft([]), 10);
});

test("keeps one message under the upload budget so it fits the hive socket", () => {
  const big = photoOfBytes(4 * 1024 * 1024);
  const admission = admitPhotos([big, big], [photoOfBytes(1024), big]);
  assert.equal(admission.admitted.length, 1);
  assert.match(admission.problem ?? "", /10 MB/);
  assert.ok(MAX_PHOTO_UPLOAD_BYTES * BASE64_CHARS_PER_BYTE < 16 * 1024 * 1024);
});

test("refuses a single photo the hive would reject as too large", () => {
  const admission = admitPhotos([], [photoOfBytes(6 * 1024 * 1024)]);
  assert.deepEqual(admission.admitted, []);
  assert.match(admission.problem ?? "", /5 MB/);
  assert.deepEqual(admitPhotos([], [photoOfBytes(10)]).problem, null);
});
