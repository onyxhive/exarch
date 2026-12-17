import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { base64Of, bytesOf, openSealedAlert, pushedAlertOf } from "./sealedAlert.ts";

const VECTOR_PATH = new URL("../../../crates/hive-core/src/fixtures/sealed_alert_vector.json", import.meta.url);
const vector = JSON.parse(readFileSync(VECTOR_PATH, "utf8"));
const pushed = { dataString: JSON.stringify(vector.sealed) };

test("opens the alert the hive sealed in the shared Rust test vector", () => {
  assert.deepEqual(openSealedAlert(vector.key, pushed), {
    hiveId: "mj3k-x9a2b",
    chatId: "chat-1",
    kind: "approval",
    title: "Work · Fix the login bug",
    body: "Needs your approval: Bash\ncargo test",
    approval: { requestId: "r1", offersApprove: true },
  });
  assert.deepEqual(openSealedAlert(vector.key, vector.sealed)?.chatId, "chat-1");
});

test("drops a push sealed with another key, tampered with, or of an unknown version", () => {
  const otherKey = base64Of(new Uint8Array(32).fill(9));
  assert.equal(openSealedAlert(otherKey, pushed), null);
  const tampered = bytesOf(vector.sealed.c);
  tampered[0] ^= 1;
  assert.equal(openSealedAlert(vector.key, { ...vector.sealed, c: base64Of(tampered) }), null);
  assert.equal(openSealedAlert(vector.key, { ...vector.sealed, v: 2 }), null);
  assert.equal(openSealedAlert(vector.key, { dataString: "not json" }), null);
  assert.equal(openSealedAlert(vector.key, null), null);
});

test("accepts only alerts that name a hive, a chat and a known kind", () => {
  const finished = { hiveId: "h1", chatId: "c1", kind: "finished", title: "T", body: "Finished", approval: null };
  assert.deepEqual(pushedAlertOf(finished), finished);
  assert.equal(pushedAlertOf({ ...finished, kind: "deleted" }), null);
  assert.equal(pushedAlertOf({ ...finished, hiveId: "" }), null);
  assert.equal(pushedAlertOf({ ...finished, title: 3 }), null);
  const asked = { ...finished, kind: "question", approval: { requestId: "r1", offersApprove: true } };
  assert.equal(pushedAlertOf(asked)?.approval, null);
  const unsure = { ...finished, kind: "approval", approval: { requestId: "r2", offersApprove: "yes" } };
  assert.deepEqual(pushedAlertOf(unsure)?.approval, { requestId: "r2", offersApprove: false });
});
