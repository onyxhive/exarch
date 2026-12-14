import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineEvent } from "./loadBuffer.ts";
import { editedStepsOf, fileEditsOf } from "./editDiff.ts";
import { withLiveChange } from "./liveChanges.ts";

function editStarted(toolUseId: string, newText: string): LineEvent {
  return {
    kind: "toolStarted",
    toolUseId,
    parentToolUseId: null,
    summary: {
      verb: "Edited",
      detail: "a.ts",
      description: "",
      filePath: "/repo/a.ts",
      edits: [{ oldText: "", newText, isClipped: false }],
    },
  };
}

function addedLines(history: readonly LineEvent[]): number {
  return fileEditsOf(editedStepsOf(history)).reduce((total, file) => total + file.added, 0);
}

test("adds a live edit to the loaded changes", () => {
  const history = withLiveChange([editStarted("t1", "one")], editStarted("t2", "two\nthree"));
  assert.equal(addedLines(history), 3);
});

test("ignores an edit that the loaded history already has", () => {
  const loaded = [editStarted("t1", "one")];
  assert.equal(withLiveChange(loaded, editStarted("t1", "one")), loaded);
});

test("drops a live edit once it fails", () => {
  const history = withLiveChange([editStarted("t1", "one")], { kind: "toolFinished", toolUseId: "t1", isError: true });
  assert.equal(addedLines(history), 0);
});

test("ignores events that do not change files", () => {
  const loaded = [editStarted("t1", "one")];
  assert.equal(withLiveChange(loaded, { kind: "text", messageId: "m1", text: "done" }), loaded);
});

test("ignores tools that finish fine", () => {
  const loaded = [editStarted("t1", "one")];
  assert.equal(withLiveChange(loaded, { kind: "toolFinished", toolUseId: "t1", isError: false }), loaded);
});
