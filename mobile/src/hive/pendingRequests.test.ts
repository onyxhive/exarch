import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "@desktop/types";
import { changesRequests, isTooLongToJudge, pendingRequestIn } from "./pendingRequests.ts";

const PERMISSION = {
  id: "1",
  kind: "permission",
  requestId: "r1",
  target: "npm test",
  isShell: true,
  reason: "Runs the tests",
} as FeedItem;

const QUESTION = { id: "2", kind: "question", requestId: "r2", questions: [{ question: "Which one?" }] } as FeedItem;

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
