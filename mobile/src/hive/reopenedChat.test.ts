import assert from "node:assert/strict";
import { test } from "node:test";
import { feedFromHistory, reduceLiveFeed, type ChatFeed } from "../../../src/feed.ts";
import { ThreadRows } from "../ui/chat/threadRows.ts";
import { withTime, type LineEvent } from "./loadBuffer.ts";
import { withLiveEvents, withNewestPage, type CachedTranscript } from "./transcriptCache.ts";

interface OpenChat {
  readonly saved: CachedTranscript;
  readonly feed: ChatFeed;
}

const TURN_ENDED: LineEvent = { kind: "turnEnded", isError: false, costUsd: null, message: null };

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

function layoutOf({ feed }: OpenChat): (string | number)[][] {
  const input = { waiting: [], rowKeys: new Map(), openFolds: new Set<string>(), agentStatuses: new Map() };
  const rows = new ThreadRows().rowsFor({ ...input, items: feed.items, isTurnActive: false, hasOlder: true });
  return rows.map(({ key, kind, gap }) => [key, kind, gap]);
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

test("keeps two replies apart when an old hive leaves out the note between them", () => {
  const start = opened(null, page(asked("u1")));
  const live = afterLive(start, answered("a1"), TURN_ENDED, answered("a2"), TURN_ENDED);
  const oldPage = page(asked("u1"), answered("a1"), answered("a2"));
  const again = opened(live.saved, oldPage);
  assert.deepEqual(layoutOf(live).map(([key]) => key), ["u1", "a1:0", "a1:copy", "a2:0"].map((key) => `line-${key}`));
  assert.deepEqual(layoutOf(again), layoutOf(live));
  assert.ok(isKeptBy(again, oldPage));
  assert.equal(again.saved.beforeCursor, "40");
  const third = opened(again.saved, page(...oldPage.events, answered("a3")));
  assert.deepEqual(layoutOf(third).slice(0, 4), layoutOf(live));
});

test("uses the break a page already has between two replies", () => {
  const start = opened(null, page(asked("u1")));
  const live = afterLive(start, answered("a1"), TURN_ENDED, answered("a2"));
  const note: LineEvent = { kind: "userText", text: "<task-notification>done</task-notification>", lineId: "n1" };
  for (const turnBreak of [asked("u2"), note, { ...TURN_ENDED, lineId: "n1" }]) {
    const newest = page(asked("u1"), answered("a1"), turnBreak, answered("a2"));
    const again = opened(live.saved, newest);
    assert.deepEqual(again.saved.events.map((event) => event.lineId), ["u1", "a1", turnBreak.lineId, "a2"]);
    assert.ok(isKeptBy(again, newest));
  }
});

test("keeps the break when a new hive takes over from an old one", () => {
  const start = opened(null, page(asked("u1")));
  const live = afterLive(start, answered("a1"), TURN_ENDED, answered("a2"));
  const again = opened(live.saved, page(asked("u1"), answered("a1"), answered("a2")));
  const note: LineEvent = { ...TURN_ENDED, lineId: "n1", happenedAt: 3 };
  const newest = page(asked("u1", 1), answered("a1", 2), note, answered("a2", 4));
  const updated = opened(again.saved, newest);
  assert.deepEqual(layoutOf(updated), layoutOf(live));
  assert.ok(isKeptBy(updated, newest));
});
