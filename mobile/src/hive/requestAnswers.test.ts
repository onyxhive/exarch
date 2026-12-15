import assert from "node:assert/strict";
import { test } from "node:test";
import type { Question } from "@desktop/types";
import {
  allowChoices,
  answersInOwnWords,
  answersOf,
  isAnswered,
  isAskedByAgent,
  NO_PICKS,
  selectedIn,
  withOptionToggled,
  withTypedAnswer,
  type ApprovalItem,
} from "./requestAnswers.ts";

function question(text: string, multiSelect = false): Question {
  return { question: text, header: "", options: [], multiSelect };
}

const APPROVAL: ApprovalItem = {
  id: "1",
  kind: "permission",
  requestId: "r1",
  toolUseId: "t1",
  requester: "main agent",
  action: "run",
  target: "npm test",
  isShell: true,
  reason: "",
  suggestions: [{ label: "Allow for this chat", value: "session" }],
  since: 0,
};

test("allowing offers once first, then every lasting rule", () => {
  assert.deepEqual(allowChoices(APPROVAL), [
    { label: "Allow once", decision: "once" },
    { label: "Allow for this chat", decision: "always", suggestion: "session" },
  ]);
});

test("only a request from another agent is named", () => {
  assert.equal(isAskedByAgent(APPROVAL), false);
  assert.equal(isAskedByAgent({ ...APPROVAL, requester: "Explore" }), true);
});

test("a single choice question keeps the last pick and a multiple choice one toggles", () => {
  const one = question("One?");
  const many = question("Many?", true);
  const single = withOptionToggled(withOptionToggled(NO_PICKS, one, "a"), one, "b");
  assert.deepEqual(selectedIn(single, one), ["b"]);
  const both = withOptionToggled(withOptionToggled(NO_PICKS, many, "a"), many, "b");
  assert.deepEqual(selectedIn(both, many), ["a", "b"]);
  assert.deepEqual(selectedIn(withOptionToggled(both, many, "a"), many), ["b"]);
});

test("typed words win over the picked option and every question needs an answer", () => {
  const first = question("First?");
  const second = question("Second?");
  const picked = withOptionToggled(NO_PICKS, first, "a");
  assert.equal(isAnswered(picked, [first, second]), false);
  const typed = withTypedAnswer(withOptionToggled(picked, second, "b"), second, " my own ");
  assert.equal(isAnswered(typed, [first, second]), true);
  assert.deepEqual(answersOf(typed, [first, second]), { "First?": "a", "Second?": "my own" });
});

test("own words replace a single answer and fill only the open ones otherwise", () => {
  const first = question("First?");
  const second = question("Second?");
  const picked = withOptionToggled(NO_PICKS, first, "a");
  assert.deepEqual(answersInOwnWords(picked, [first], "words"), { "First?": "words" });
  assert.deepEqual(answersInOwnWords(picked, [first, second], "words"), { "First?": "a", "Second?": "words" });
});
