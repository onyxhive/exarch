import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatFeed } from "@desktop/feed";
import type { FeedItem } from "@desktop/types";
import { isCompactSummary } from "../../../src/compactSummary.ts";
import { lacksCommand, OlderPages, withOlderItems, type OlderPageRequest } from "./historyPages.ts";

function note(id: string): FeedItem {
  return { id, kind: "note", text: id };
}

function requested(pages: OlderPages): OlderPageRequest {
  const request = pages.nextRequest();
  assert.ok(request);
  pages.start(request);
  return request;
}

test("puts an older page before the loaded items and keeps the live state", () => {
  const feed: ChatFeed = {
    items: [note("newest")],
    runningTools: { t1: "Running ls" },
    shells: {},
    turnStartedAt: 5,
    decisions: {},
  };
  const merged = withOlderItems(feed, [note("oldest"), note("older")]);
  assert.deepEqual(
    merged.items.map((item) => item.id),
    ["oldest", "older", "newest"],
  );
  assert.equal(merged.items[2], feed.items[0]);
  assert.deepEqual(merged.runningTools, feed.runningTools);
  assert.equal(merged.turnStartedAt, 5);
});

test("shows a message once when an older page overlaps the loaded ones", () => {
  const feed: ChatFeed = { items: [note("b"), note("c")], runningTools: {}, shells: {}, turnStartedAt: null, decisions: {} };
  const merged = withOlderItems(feed, [note("a"), note("b")]);
  assert.deepEqual(
    merged.items.map((item) => item.id),
    ["a", "b", "c"],
  );
  assert.equal(merged.items[1], feed.items[0]);
});

test("knows a compact summary by its opening only", () => {
  const opening = "This session is being continued from a previous conversation that ran out of context.";
  assert.equal(isCompactSummary(`${opening} The summary below covers the earlier part.\n\nSummary:\n1. Walrus`), true);
  assert.equal(isCompactSummary(`Why does it say "${opening}"?`), false);
  assert.equal(isCompactSummary("This session is being continued from a previous conversation, right?"), false);
});

test("falls back to the full history only when the hive lacks paging", () => {
  assert.equal(lacksCommand(new Error("not allowed remotely")), true);
  assert.equal(lacksCommand(new Error("unknown command: load_chat_history_page")), true);
  assert.equal(lacksCommand(new Error("chat not found")), false);
  assert.equal(lacksCommand(new Error("The hive is offline")), false);
});

test("asks for one older page at a time until the start of the chat", () => {
  const pages = new OlderPages();
  assert.equal(pages.nextRequest(), null);

  pages.reset("40");
  const first = requested(pages);
  assert.equal(first.before, "40");
  assert.equal(pages.nextRequest(), null);

  pages.settle(first, "12");
  const second = requested(pages);
  assert.equal(second.before, "12");

  pages.settle(second, null);
  assert.equal(pages.nextRequest(), null);
});

test("retries the same page after a failure", () => {
  const pages = new OlderPages();
  pages.reset("40");
  const failed = requested(pages);
  pages.settle(failed, failed.before);
  assert.equal(pages.nextRequest()?.before, "40");
});

test("ignores a page that was in flight when the newest page reloaded", () => {
  const pages = new OlderPages();
  pages.reset("40");
  const stale = requested(pages);
  pages.reset("40");
  assert.equal(pages.isCurrent(stale), false);

  const fresh = requested(pages);
  pages.settle(stale, null);
  assert.equal(pages.isCurrent(fresh), true);
  pages.settle(fresh, "12");
  assert.equal(pages.nextRequest()?.before, "12");
});

test("still knows about older messages while the newest page reloads", () => {
  const pages = new OlderPages();
  pages.reset("40");
  const stale = requested(pages);
  pages.pause();
  assert.equal(pages.hasOlder(), true);
  assert.equal(pages.isCurrent(stale), false);
  assert.equal(pages.nextRequest(), null);

  pages.resume();
  assert.equal(pages.nextRequest()?.before, "40");
});
