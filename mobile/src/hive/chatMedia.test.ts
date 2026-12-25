import assert from "node:assert/strict";
import { test } from "node:test";
import {
  forEachMediaPiece,
  mediaFailureText,
  mediaKindOf,
  mediaPathOf,
  type MediaPiece,
} from "../../../src/chatMedia.ts";

function pieceOf(bytes: Uint8Array, piece: Partial<MediaPiece> = {}): MediaPiece {
  const dataBase64 = Buffer.from(bytes).toString("base64");
  return { mediaType: "image/png", size: bytes.length, modified: 1, dataBase64, ...piece };
}

function fileServer(file: Uint8Array, pieceBytes: number) {
  const offsets: number[] = [];
  const load = async (offset: number) => {
    offsets.push(offset);
    return pieceOf(file.slice(offset, offset + pieceBytes), { size: file.length });
  };
  return { offsets, load };
}

function answering(...pieces: MediaPiece[]) {
  return async () => pieces.shift() ?? assert.fail("asked for a piece too many");
}

const ignorePiece = () => undefined;

test("reads the file path out of an image source", () => {
  assert.equal(mediaPathOf("/a/b.png"), "/a/b.png");
  assert.equal(mediaPathOf("/a/b%20c.png"), "/a/b c.png");
  assert.equal(mediaPathOf("/a/b c.png"), "/a/b c.png");
  assert.equal(mediaPathOf("/a/%D8%B5%D9%88%D8%B1%D8%A9.png"), "/a/صورة.png");
  assert.equal(mediaPathOf("/a/100%.png"), "/a/100%.png");
  assert.equal(mediaPathOf("/a/100%%20b.png"), "/a/100% b.png");
  assert.equal(mediaPathOf("/a/%ff.png"), "/a/%ff.png");
});

test("leaves web, embedded and relative sources alone", () => {
  for (const src of ["https://x.dev/a.png", "data:image/png;base64,AA==", "file:///a.png", "a.png", "./a.png", ""]) {
    assert.equal(mediaPathOf(src), null, src);
  }
  assert.equal(mediaPathOf("//x.dev/a.png"), null);
});

test("knows the kind of every file it can show", () => {
  const kinds = {
    image: ["png", "jpg", "jpeg", "gif", "webp", "svg"],
    video: ["mp4", "m4v", "mov", "webm"],
    html: ["html", "htm"],
  };
  for (const [kind, extensions] of Object.entries(kinds)) {
    for (const extension of extensions) {
      assert.equal(mediaKindOf(`/a/b.${extension}`), kind);
      assert.equal(mediaKindOf(`/a/b.${extension.toUpperCase()}`), kind);
    }
  }
  for (const path of ["/a/b.txt", "/a/b", "/a.png/b", "/a/.png", "/a/b.png.zip", "/a/b.constructor", "/a/b."]) {
    assert.equal(mediaKindOf(path), null, path);
  }
});

test("asks for pieces in order until the whole file has arrived", async () => {
  const file = Uint8Array.from({ length: 10 }, (_, index) => index);
  const { offsets, load } = fileServer(file, 4);
  const taken: [number, string][] = [];
  await forEachMediaPiece(load, (piece, offset) => void taken.push([offset, piece.dataBase64]));
  assert.deepEqual(offsets, [0, 4, 8]);
  assert.deepEqual(taken.map(([offset]) => offset), [0, 4, 8]);
  assert.deepEqual(Buffer.concat(taken.map(([, data]) => Buffer.from(data, "base64"))), Buffer.from(file));
});

test("waits for each piece to be taken before asking for the next", async () => {
  const { load } = fileServer(new Uint8Array(4), 2);
  const steps: string[] = [];
  await forEachMediaPiece(
    (offset) => {
      steps.push(`load ${offset}`);
      return load(offset);
    },
    async (_, offset) => {
      await Promise.resolve();
      steps.push(`taken ${offset}`);
    },
  );
  assert.deepEqual(steps, ["load 0", "taken 0", "load 2", "taken 2"]);
});

test("takes an empty file once", async () => {
  const { offsets, load } = fileServer(new Uint8Array(0), 4);
  const sizes: number[] = [];
  await forEachMediaPiece(load, (piece) => void sizes.push(piece.size));
  assert.deepEqual(offsets, [0]);
  assert.deepEqual(sizes, [0]);
});

test("never joins two versions of a file", async () => {
  const first = pieceOf(new Uint8Array(2), { size: 4 });
  const resized = pieceOf(new Uint8Array(2), { size: 5 });
  const rewritten = pieceOf(new Uint8Array(2), { size: 4, modified: 2 });
  await assert.rejects(forEachMediaPiece(answering(first, resized), ignorePiece));
  await assert.rejects(forEachMediaPiece(answering(first, rewritten), ignorePiece));
});

test("gives up when an empty piece arrives early", async () => {
  const empty = pieceOf(new Uint8Array(0), { size: 4 });
  await assert.rejects(forEachMediaPiece(answering(empty), ignorePiece));
  await assert.rejects(forEachMediaPiece(answering(pieceOf(new Uint8Array(2), { size: 4 }), empty), ignorePiece));
});

test("explains in a few words why a file is not shown", () => {
  const texts: [unknown, string][] = [
    [new Error("media-missing: this file is gone"), "This file is gone"],
    ["media-too-big: this file is too big to show", "This file is too big to show"],
    ["media-unsupported: only image, video and HTML files can be shown", "This file can't be shown"],
    [new Error("media-not-shown: no reply in this chat shows this file"), "This file can't be shown"],
    [new Error("not allowed remotely"), "Update Exarch on this machine to see this"],
    ["unknown command: load_chat_media", "Update Exarch on this machine to see this"],
    [new Error("The hive is not connected"), "Couldn't load this file"],
    [undefined, "Couldn't load this file"],
  ];
  for (const [error, text] of texts) assert.equal(mediaFailureText(error), text);
});
