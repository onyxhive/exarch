import assert from "node:assert/strict";
import { test } from "node:test";
import { feedFromHistory, reduceLiveFeed, type ChatFeed } from "../../../src/feed.ts";
import { withTime, type LineEvent } from "./loadBuffer.ts";
import { withLiveEvents, withNewestPage, type CachedTranscript } from "./transcriptCache.ts";

interface OpenChat {
  readonly saved: CachedTranscript;
  readonly feed: ChatFeed;
}

function asked(lineId: string, happenedAt?: number): LineEvent {
  return { kind: "userText", text: lineId, lineId, happenedAt };
}

function answered(lineId: string, happenedAt?: number): LineEvent {
  return { kind: "text", messageId: lineId, text: lineId, lineId, happenedAt };
}

function page(...events: LineEvent[]): CachedTranscript {
  return { events, beforeCursor: "40" };
}

function opened(saved: CachedTranscript | null, newest: CachedTranscript): OpenChat {
  const stored = saved && (JSON.parse(JSON.stringify(saved)) as CachedTranscript);
  const merged = withNewestPage(stored, newest);
  if (stored) assert.equal(withNewestPage(merged, newest), merged);
  return { saved: merged, feed: feedFromHistory(merged.events) };
}

function afterLive(chat: OpenChat, ...received: LineEvent[]): OpenChat {
  const events = received.map(withTime);
  return { saved: withLiveEvents(chat.saved, events), feed: events.reduce(reduceLiveFeed, chat.feed) };
}

function timesOf({ feed }: OpenChat): (number | undefined)[] {
  return feed.items.flatMap((item) => (item.kind === "user" || item.kind === "agent" ? [item.happenedAt] : []));
}

function isKeptBy(chat: OpenChat, newest: CachedTranscript): boolean {
  return withNewestPage(chat.saved, newest) === chat.saved;
}

test("keeps the time of a live message when an old hive sends none", () => {
  const live = afterLive(opened(null, page(asked("u0"), answered("a0"))), asked("u1"), answered("a1"));
  const oldPage = page(asked("u1"), answered("a1"));
  const again = opened(live.saved, oldPage);
  assert.deepEqual(timesOf(again), timesOf(live));
  assert.equal(timesOf(again).filter((time) => time !== undefined).length, 2);
  assert.equal(again.saved.events.length, 4);
  assert.ok(isKeptBy(again, oldPage));
  const withNews = page(asked("u1"), answered("a1"), asked("u2"));
  const third = opened(again.saved, withNews);
  assert.deepEqual(timesOf(third), [...timesOf(live), undefined]);
  assert.equal(third.saved.events.length, 5);
  assert.ok(isKeptBy(third, withNews));
});

test("drops older undated lines once when the hive starts to send times", () => {
  const live = afterLive(opened(null, page(asked("u0"), answered("a0"))), asked("u1"), answered("a1"));
  const newPage = page(asked("u1", 10), answered("a1", 20));
  const updated = opened(live.saved, newPage);
  assert.deepEqual(timesOf(updated), [10, 20]);
  assert.ok(isKeptBy(updated, newPage));
});
