import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertAnswerOf,
  alertCategoryOf,
  alertDataOf,
  alertNotificationId,
  alertPlaceOf,
  APPROVAL_CATEGORY,
  DENY_ONLY_CATEGORY,
  phoneAlertOf,
} from "./phoneAlerts.ts";

const APPROVAL = {
  chatId: "c1",
  kind: "approval",
  title: "Work · Fix the login bug",
  body: "Needs your approval: Bash\ncargo test",
  approval: { requestId: "r1", offersApprove: true },
};

test("reads the alert a hive sends and refuses anything malformed", () => {
  assert.deepEqual(phoneAlertOf(APPROVAL), APPROVAL);
  const finished = { chatId: "c2", kind: "finished", title: "Fix", body: "Finished", approval: null };
  assert.deepEqual(phoneAlertOf(finished), finished);
  assert.equal(phoneAlertOf({ ...finished, approval: { requestId: "r1", offersApprove: true } })?.approval, null);
  assert.equal(phoneAlertOf({ ...finished, kind: "shouted" }), null);
  assert.equal(phoneAlertOf({ ...finished, chatId: "" }), null);
  assert.equal(phoneAlertOf({ ...finished, title: 3 }), null);
  assert.equal(phoneAlertOf({ ...APPROVAL, approval: { requestId: "r1" } }), null);
  assert.equal(phoneAlertOf("phone-alert"), null);
});

test("offers Approve only when the hive says the summary shows everything", () => {
  const approval = phoneAlertOf(APPROVAL)!;
  assert.equal(alertCategoryOf(approval), APPROVAL_CATEGORY);
  const denyOnly = phoneAlertOf({ ...APPROVAL, approval: { requestId: "r1", offersApprove: false } })!;
  assert.equal(alertCategoryOf(denyOnly), DENY_ONLY_CATEGORY);
  const question = phoneAlertOf({ ...APPROVAL, kind: "question", approval: null })!;
  assert.equal(alertCategoryOf(question), undefined);
});

test("one notification per chat on each hive, so a newer alert replaces the older one", () => {
  assert.equal(alertNotificationId({ hiveId: "h1", chatId: "c1" }), alertNotificationId({ hiveId: "h1", chatId: "c1" }));
  assert.notEqual(alertNotificationId({ hiveId: "h1", chatId: "c1" }), alertNotificationId({ hiveId: "h2", chatId: "c1" }));
});

test("a tapped alert leads back to its chat and its buttons answer the request it asked about", () => {
  const data = alertDataOf("h1", phoneAlertOf(APPROVAL)!);
  assert.deepEqual(alertPlaceOf(data), { hiveId: "h1", chatId: "c1" });
  assert.deepEqual(alertAnswerOf("approve", data), { hiveId: "h1", chatId: "c1", requestId: "r1", decision: "once" });
  assert.deepEqual(alertAnswerOf("deny", data), { hiveId: "h1", chatId: "c1", requestId: "r1", decision: "deny" });
  assert.equal(alertAnswerOf("expo.modules.notifications.actions.DEFAULT", data), null);
  assert.equal(alertAnswerOf("approve", alertDataOf("h1", phoneAlertOf({ ...APPROVAL, kind: "finished" })!)), null);
  assert.equal(alertPlaceOf({ hiveId: "h1" }), null);
});
