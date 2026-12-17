import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALERTS_CHANNEL,
  APPROVAL_CATEGORY,
  DENY_ONLY_CATEGORY,
  alertAnswerOf,
  alertNotice,
  alertPlaceOf,
  unsentNotice,
} from "./alertNotice.ts";
import type { PushedAlert } from "./sealedAlert.ts";

const DEFAULT_TAP = "expo.modules.notifications.actions.DEFAULT";
const finished: PushedAlert = {
  hiveId: "h1",
  chatId: "c1",
  kind: "finished",
  title: "Work · Fix",
  body: "Finished",
  approval: null,
};
const approval: PushedAlert = { ...finished, kind: "approval", approval: { requestId: "r1", offersApprove: true } };

function tapped(actionIdentifier: string, content: Record<string, unknown>, identifier = "h1.c1") {
  return { actionIdentifier, notification: { request: { identifier, content } } };
}

test("shows one alert per chat on the chat alerts channel, named after its hive", () => {
  assert.deepEqual(alertNotice(finished, "MacBook"), {
    identifier: "h1.c1",
    content: {
      title: "Work · Fix",
      body: "Finished",
      subtitle: "MacBook",
      categoryIdentifier: undefined,
      data: { hiveId: "h1", chatId: "c1", requestId: null },
    },
    trigger: { channelId: ALERTS_CHANNEL },
  });
  assert.equal(alertNotice({ ...finished, chatId: "c2" }, "MacBook").identifier, "h1.c2");
});

test("offers approve and deny only when the hive allows approving from the alert", () => {
  const approvable = alertNotice(approval, "Mac").content;
  assert.equal(approvable.categoryIdentifier, APPROVAL_CATEGORY);
  assert.deepEqual(approvable.data, { hiveId: "h1", chatId: "c1", requestId: "r1" });
  const denyOnly = alertNotice({ ...approval, approval: { requestId: "r2", offersApprove: false } }, "Mac");
  assert.equal(denyOnly.content.categoryIdentifier, DENY_ONLY_CATEGORY);
});

test("replaces an alert it could not answer with one that has nothing left to answer", () => {
  const unsent = unsentNotice({ hiveId: "h1", chatId: "c1" }, "Mac");
  assert.equal(unsent.identifier, "h1.c1");
  assert.deepEqual(unsent.content.data, { hiveId: "h1", chatId: "c1" });
  assert.equal(alertAnswerOf(tapped("approve", unsent.content as Record<string, unknown>)), null);
});

test("reads the chat a tap opens, from the app or from a background task", () => {
  const data = { hiveId: "h1", chatId: "c1", requestId: null };
  assert.deepEqual(alertPlaceOf(tapped(DEFAULT_TAP, { data })), { hiveId: "h1", chatId: "c1" });
  assert.deepEqual(alertPlaceOf(tapped(DEFAULT_TAP, { dataString: JSON.stringify(data) })), {
    hiveId: "h1",
    chatId: "c1",
  });
  assert.equal(alertPlaceOf(tapped(DEFAULT_TAP, { data: { chatId: "c1" } })), null);
  assert.equal(alertPlaceOf(null), null);
});

test("turns approve and deny buttons into permission answers and ignores anything else", () => {
  const data = { hiveId: "h1", chatId: "c1", requestId: "r1" };
  const expected = { hiveId: "h1", chatId: "c1", requestId: "r1", identifier: "h1.c1" };
  assert.deepEqual(alertAnswerOf(tapped("approve", { data })), { ...expected, decision: "once" });
  assert.deepEqual(alertAnswerOf(tapped("deny", { dataString: JSON.stringify(data) })), {
    ...expected,
    decision: "deny",
  });
  assert.equal(alertAnswerOf(tapped(DEFAULT_TAP, { data })), null);
  assert.equal(alertAnswerOf(tapped("toString", { data })), null);
  assert.equal(alertAnswerOf(tapped("approve", { data: { ...data, requestId: null } })), null);
});
