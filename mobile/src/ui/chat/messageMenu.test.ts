import assert from "node:assert/strict";
import { test } from "node:test";
import { messageActions } from "./messageMenu.ts";

test("offers copy and resend for a sent message", () => {
  assert.deepEqual(messageActions({ text: "Hi", sendState: "sent", canResend: true }), ["copy", "resend"]);
});

test("offers no copy of a message with photos only", () => {
  assert.deepEqual(messageActions({ text: " ", sendState: "sent", canResend: true }), ["resend"]);
});

test("offers no resend while the chat can't take it or the message was not delivered", () => {
  assert.deepEqual(messageActions({ text: "Hi", sendState: "sent", canResend: false }), ["copy"]);
  assert.deepEqual(messageActions({ text: "Hi", sendState: "sending", canResend: true }), ["copy"]);
  assert.deepEqual(messageActions({ text: "Hi", sendState: "failed", canResend: true }), ["copy"]);
});
