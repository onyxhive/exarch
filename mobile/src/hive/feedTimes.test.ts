import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "@desktop/types";
import { EMPTY_FEED, feedFromHistory, reduceLiveFeed } from "../../../src/feed.ts";
import type { LineEvent } from "./loadBuffer.ts";

function asked(text: string, lineId: string, happenedAt?: number): LineEvent {
  return { kind: "userText", text, lineId, happenedAt };
}

function answered(text: string, messageId: string, happenedAt?: number): LineEvent {
  return { kind: "text", messageId, text, lineId: messageId, happenedAt };
}

function live(...events: LineEvent[]): FeedItem[] {
  return events.reduce(reduceLiveFeed, EMPTY_FEED).items;
}

function timesOf(items: readonly FeedItem[]): (number | undefined)[] {
  return items.map((item) => (item.kind === "user" || item.kind === "agent" ? item.happenedAt : undefined));
}

test("keeps the time of every message, from history and live", () => {
  const events = [asked("Hi", "u1", 10), answered("Hello", "a1", 20)];
  assert.deepEqual(timesOf(feedFromHistory(events).items), [10, 20]);
  assert.deepEqual(timesOf(live(...events)), [10, 20]);
});

test("leaves history without times undated and dates live messages by the phone", () => {
  const events = [asked("Hi", "u1"), answered("Hello", "a1")];
  assert.deepEqual(timesOf(feedFromHistory(events).items), [undefined, undefined]);
  const before = Date.now();
  assert.ok(timesOf(live(...events)).every((time) => time !== undefined && time >= before));
});

test("dates a streamed message by when its text was complete", () => {
  const delta: LineEvent = { kind: "textDelta", messageId: "a1", index: 0, text: "Hel", happenedAt: 10 };
  assert.deepEqual(timesOf(live(delta)), [10]);
  assert.deepEqual(timesOf(live(delta, { ...delta, text: "lo", happenedAt: 15 })), [15]);
  assert.deepEqual(timesOf(live(delta, answered("Hello", "a1", 20))), [20]);
});
