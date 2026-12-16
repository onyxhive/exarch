import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "@desktop/types";
import { isAutomaticText } from "../../../src/automaticText.ts";
import { EMPTY_FEED, feedFromHistory, reduceLiveFeed } from "../../../src/feed.ts";
import type { LineEvent } from "./loadBuffer.ts";

const SUMMARY = "This session is being continued from a previous conversation that ran out of context.";
const NOTE = "<task-notification>\n<status>completed</status>\n</task-notification>";

function asked(text: string, lineId: string): LineEvent {
  return { kind: "userText", text, lineId };
}

function answered(text: string, messageId: string): LineEvent {
  return { kind: "text", messageId, text, lineId: messageId };
}

function turnEnded(lineId?: string): LineEvent {
  return { kind: "turnEnded", isError: false, costUsd: null, message: null, lineId };
}

function live(...events: LineEvent[]): FeedItem[] {
  return events.reduce(reduceLiveFeed, EMPTY_FEED).items;
}

function kindsOf(items: readonly FeedItem[]): string[] {
  return items.map((item) => item.kind);
}

test("knows automatic text by its opening only", () => {
  for (const opening of [SUMMARY, NOTE, "<local-command-stdout>Done</local-command-stdout>"]) {
    assert.equal(isAutomaticText(`${opening} More.`), true);
    assert.equal(isAutomaticText(`Why does it say "${opening}"?`), false);
  }
  assert.equal(isAutomaticText("This session is being continued from a previous conversation, right?"), false);
});

test("ends the turn at an automatic note, the same for an old hive, a new one and live", () => {
  const first = [asked("Hi", "u1"), answered("One", "a1")];
  const second = answered("Two", "a2");
  const kinds = ["user", "agent", "turnEnd", "agent"];
  assert.deepEqual(kindsOf(feedFromHistory([...first, asked(NOTE, "n1"), second]).items), kinds);
  assert.deepEqual(kindsOf(feedFromHistory([...first, turnEnded("n1"), second]).items), kinds);
  assert.deepEqual(kindsOf(live(...first, turnEnded(), second)), kinds);
});

test("shows nothing for a summary or the output of a command", () => {
  const events = [asked(SUMMARY, "s1"), asked("<local-command-stdout>Done</local-command-stdout>", "c1")];
  assert.deepEqual(feedFromHistory(events).items, []);
  assert.deepEqual(live(...events), []);
});
