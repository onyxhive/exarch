import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "@desktop/types";
import {
  afterEvent,
  afterFailedLoad,
  changesRequests,
  isCurrentReading,
  isTooLongToJudge,
  pendingRequestIn,
  unconfirmed,
  UNREAD_REQUEST,
  unwatched,
  type RequestReading,
} from "./pendingRequests.ts";

const PERMISSION = {
  id: "1",
  kind: "permission",
  requestId: "r1",
  target: "npm test",
  isShell: true,
  reason: "Runs the tests",
} as FeedItem;

const QUESTION = { id: "2", kind: "question", requestId: "r2", questions: [{ question: "Which one?" }] } as FeedItem;

const ASKED_AT = 10;
const ASKED_AGAIN_AT = 20;
const WATCHED: RequestReading = {
  request: pendingRequestIn([PERMISSION]),
  chatUpdatedAt: ASKED_AT,
  isWatched: true,
};

test("the oldest open request is shown first with the total", () => {
  const request = pendingRequestIn([{ id: "0", kind: "interrupted" }, PERMISSION, QUESTION]);
  assert.equal(request?.text, "npm test");
  assert.equal(request?.isCommand, true);
  assert.equal(request?.reason, "Runs the tests");
  assert.equal(request?.count, 2);
});

test("a question shows its first question", () => {
  assert.equal(pendingRequestIn([QUESTION])?.text, "Which one?");
});

test("a chat without open requests has none", () => {
  assert.equal(pendingRequestIn([{ id: "0", kind: "interrupted" }]), null);
});

test("only request events refresh the card", () => {
  assert.equal(changesRequests("permissionRequested"), true);
  assert.equal(changesRequests("textDelta"), false);
});

test("a request that does not fit the card is not judged from the card", () => {
  assert.equal(isTooLongToJudge("pnpm test"), false);
  assert.equal(isTooLongToJudge("a".repeat(400)), true);
  assert.equal(isTooLongToJudge("line\n".repeat(12)), true);
});

test("a saved request is not current once the chat has changed", () => {
  const saved = unwatched(WATCHED);
  assert.equal(isCurrentReading(saved, ASKED_AT), true);
  assert.equal(isCurrentReading(saved, ASKED_AGAIN_AT), false);
  assert.equal(isCurrentReading(UNREAD_REQUEST, ASKED_AT), false);
});

test("a watched request stays current while the chat changes around it", () => {
  const afterOther = afterEvent(WATCHED, { kind: "permissionDecided", requestId: "other", decision: "once" });
  assert.equal(afterOther, WATCHED);
  assert.equal(isCurrentReading(afterOther, ASKED_AGAIN_AT), true);
});

test("a request answered elsewhere is no longer current, even before the chat changes", () => {
  const answered = afterEvent(WATCHED, { kind: "permissionDecided", requestId: "r1", decision: "once" });
  const ended = afterEvent(WATCHED, { kind: "processExited", message: "" });
  assert.equal(isCurrentReading(answered, ASKED_AT), false);
  assert.equal(isCurrentReading(ended, ASKED_AT), false);
});

test("an answered question is no longer current", () => {
  const asked: RequestReading = { ...WATCHED, request: pendingRequestIn([QUESTION]) };
  const answered = afterEvent(asked, { kind: "questionAnswered", requestId: "r2", answers: {} });
  assert.equal(isCurrentReading(answered, ASKED_AT), false);
});

test("a lost connection keeps the request on screen but not current", () => {
  const lost = unconfirmed(WATCHED);
  assert.equal(lost.request, WATCHED.request);
  assert.equal(isCurrentReading(lost, ASKED_AT), false);
});

test("a failed load drops only a request that is not known to be current", () => {
  assert.equal(afterFailedLoad(WATCHED, ASKED_AGAIN_AT), WATCHED);
  assert.equal(afterFailedLoad(unwatched(WATCHED), ASKED_AGAIN_AT), UNREAD_REQUEST);
});
