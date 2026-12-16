import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineEvent } from "./loadBuffer.ts";
import {
  isCachedTranscript,
  MAX_CACHED_EVENTS,
  withLiveEvents,
  withNewestPage,
  withTranscriptUsed,
  type CachedTranscript,
} from "./transcriptCache.ts";

function said(lineId: string, text = lineId): LineEvent {
  return { kind: "userText", text, lineId };
}

function saidAt(lineId: string, happenedAt: number): LineEvent {
  return { ...said(lineId), happenedAt };
}

function lineIds(transcript: CachedTranscript): (string | undefined)[] {
  return transcript.events.map((event) => event.lineId);
}

const LIMITS = { maxChats: 3, maxBytes: 100 };

test("keeps cached older lines and takes the newest page for the overlap", () => {
  const cached = { events: [said("a"), said("b"), said("c", "stale")], beforeCursor: "10" };
  const merged = withNewestPage(cached, { events: [said("b"), said("c", "fresh"), said("d")], beforeCursor: "11" });
  assert.deepEqual(lineIds(merged), ["a", "b", "c", "d"]);
  assert.deepEqual(merged.events[2], said("c", "fresh"));
  assert.equal(merged.beforeCursor, "10");
});

test("uses the newest page alone when it does not reach the cached lines", () => {
  const cached = { events: [said("a"), said("b")], beforeCursor: "4" };
  const page = { events: [said("x"), said("y")], beforeCursor: "90" };
  assert.equal(withNewestPage(cached, page), page);
  assert.equal(withNewestPage(null, page), page);
});

test("uses the newest page alone when it starts at or before the cached lines", () => {
  const cached = { events: [said("b"), said("c")], beforeCursor: "4" };
  const page = { events: [said("a"), said("b"), said("c"), said("d")], beforeCursor: null };
  assert.equal(withNewestPage(cached, page), page);
});

test("drops the cached lines once the merge grows past the cap", () => {
  const older = Array.from({ length: MAX_CACHED_EVENTS }, (_, index) => said(`old-${index}`));
  const cached = { events: [...older, said("last")], beforeCursor: "1" };
  const page = { events: [said("last"), said("next")], beforeCursor: "500" };
  assert.equal(withNewestPage(cached, page), page);
});

test("saves live events except streaming text deltas", () => {
  const transcript = { events: [said("a")], beforeCursor: null };
  const live: LineEvent[] = [
    { kind: "textDelta", messageId: "m", index: 0, text: "par" },
    { kind: "text", messageId: "m", text: "partial reply", lineId: "b" },
  ];
  assert.deepEqual(lineIds(withLiveEvents(transcript, live)), ["a", "b"]);
  assert.equal(withLiveEvents(transcript, [live[0]]), transcript);
});

test("recognises a transcript read back from storage", () => {
  assert.equal(isCachedTranscript(JSON.parse(JSON.stringify({ events: [said("a")], beforeCursor: null }))), true);
  assert.equal(isCachedTranscript({ events: "nope", beforeCursor: null }), false);
  assert.equal(isCachedTranscript({ events: [], beforeCursor: 3 }), false);
});

test("evicts the least recently used chats past the chat limit", () => {
  let recent = withTranscriptUsed([], { chatId: "a", bytes: 10 }, LIMITS).kept;
  recent = withTranscriptUsed(recent, { chatId: "b", bytes: 10 }, LIMITS).kept;
  recent = withTranscriptUsed(recent, { chatId: "c", bytes: 10 }, LIMITS).kept;
  recent = withTranscriptUsed(recent, { chatId: "a", bytes: 12 }, LIMITS).kept;
  const { kept, evicted } = withTranscriptUsed(recent, { chatId: "d", bytes: 10 }, LIMITS);
  assert.deepEqual(kept.map((chat) => chat.chatId), ["d", "a", "c"]);
  assert.deepEqual(evicted, ["b"]);
});

test("evicts older chats once the total size passes the byte limit but always keeps the newest", () => {
  const recent = [
    { chatId: "b", bytes: 40 },
    { chatId: "c", bytes: 10 },
  ];
  assert.deepEqual(withTranscriptUsed(recent, { chatId: "a", bytes: 70 }, LIMITS).evicted, ["b", "c"]);
  assert.deepEqual(withTranscriptUsed(recent, { chatId: "huge", bytes: 500 }, LIMITS), {
    kept: [{ chatId: "huge", bytes: 500 }],
    evicted: ["b", "c"],
  });
});

test("keeps the cached transcript itself when the page brings nothing new", () => {
  const cached = { events: [said("a"), said("b")], beforeCursor: "4" };
  assert.equal(withNewestPage(cached, { events: [said("b")], beforeCursor: "5" }), cached);
  assert.equal(withNewestPage(cached, { events: [said("a"), said("b")], beforeCursor: "4" }), cached);
  assert.notEqual(withNewestPage(cached, { events: [said("b", "edited")], beforeCursor: "5" }), cached);
});

test("takes the times of a fresh page once, then keeps the saved copy", () => {
  const cached = { events: [said("a"), said("b")], beforeCursor: "4" };
  const page = { events: [saidAt("a", 1), saidAt("b", 2)], beforeCursor: "4" };
  const dated = withNewestPage(cached, page);
  assert.equal(dated, page);
  assert.equal(withNewestPage(dated, { events: [saidAt("a", 1), saidAt("b", 2)], beforeCursor: "4" }), dated);
});

test("treats a live event and its transcript line as the same despite their clocks", () => {
  const cached = { events: [saidAt("a", 1), saidAt("b", 2)], beforeCursor: "4" };
  assert.equal(withNewestPage(cached, { events: [saidAt("b", 9)], beforeCursor: "5" }), cached);
  assert.equal(withNewestPage(cached, { events: [said("b")], beforeCursor: "5" }), cached);
});

test("lets go of older saved lines without times so they load again with them", () => {
  const cached = { events: [said("a"), said("b")], beforeCursor: "4" };
  const page = { events: [saidAt("b", 2)], beforeCursor: "5" };
  assert.equal(withNewestPage(cached, page), page);
  const older = { events: [saidAt("a", 1), said("b")], beforeCursor: "4" };
  assert.deepEqual(withNewestPage(older, page), { events: [saidAt("a", 1), saidAt("b", 2)], beforeCursor: "4" });
});
