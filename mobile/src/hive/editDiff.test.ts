import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentEvent } from "@desktop/agentEvents";
import { editedStepsOf, fileEditsOf, firstLinesOf, hunksOf, lineDiff, totalsOf, type EditLine } from "./editDiff.ts";

function rendered(lines: EditLine[]): string[] {
  const signs = { context: " ", addition: "+", deletion: "-" };
  return lines.map((line) => `${signs[line.kind]}${line.text}`);
}

test("diffs replaced lines and keeps unchanged ones as context", () => {
  assert.deepEqual(rendered(lineDiff("a\nb\nc\n", "a\nB\nc\nd\n")), [" a", "-b", "+B", " c", "+d"]);
  assert.deepEqual(rendered(lineDiff("", "x\ny")), ["+x", "+y"]);
  assert.deepEqual(rendered(lineDiff("gone", "")), ["-gone"]);
});

test("aligns moved blocks around shared lines", () => {
  assert.deepEqual(rendered(lineDiff("1\n2\n3\n4", "1\n3\n4\n5")), [" 1", "-2", " 3", " 4", "+5"]);
});

test("cuts long unchanged runs into separate hunks with two lines of context", () => {
  const before = Array.from({ length: 12 }, (_, at) => `line ${at}`);
  const after = [...before];
  after[1] = "first change";
  after[10] = "second change";
  const hunks = hunksOf(lineDiff(before.join("\n"), after.join("\n")));
  assert.equal(hunks.length, 2);
  assert.deepEqual(rendered(hunks[0]), [" line 0", "-line 1", "+first change", " line 2", " line 3"]);
  assert.deepEqual(rendered(hunks[1]), [" line 8", " line 9", "-line 10", "+second change", " line 11"]);
});

test("groups edits per file, skips failed ones and counts lines", () => {
  const edit = (oldText: string, newText: string) => [{ oldText, newText, isClipped: false }];
  const files = fileEditsOf([
    { detail: "a.ts", filePath: "/repo/src/ui/a.ts", isFailed: false, edits: edit("x", "y") },
    { detail: "b.ts", filePath: "/repo/b.ts", isFailed: true, edits: edit("", "z") },
    { detail: "a.ts", filePath: "/repo/src/ui/a.ts", isFailed: false, edits: edit("", "new\nlines") },
    { detail: "Read", filePath: "/repo/c.ts", isFailed: false },
  ]);
  assert.equal(files.length, 1);
  assert.deepEqual([files[0].name, files[0].folder, files[0].added, files[0].removed], ["a.ts", "src/ui", 3, 1]);
  assert.deepEqual(totalsOf(files), { added: 3, removed: 1 });
});

test("collects edited steps from history and marks the ones whose tool failed", () => {
  const summary = { verb: "Edited", detail: "a.ts", description: "", filePath: "/a.ts" };
  const events: AgentEvent[] = [
    { kind: "toolStarted", toolUseId: "t1", parentToolUseId: null, summary: { ...summary, edits: [] } },
    { kind: "toolStarted", toolUseId: "t2", parentToolUseId: "agent", summary: { ...summary, edits: [] } },
    { kind: "toolStarted", toolUseId: "t3", parentToolUseId: null, summary },
    { kind: "toolFinished", toolUseId: "t2", isError: true },
  ];
  assert.deepEqual(
    editedStepsOf(events).map((step) => step.isFailed),
    [false, true],
  );
});

test("shows only the first lines of a huge diff and counts the rest", () => {
  const line = (text: string): EditLine => ({ kind: "addition", text });
  const limited = firstLinesOf([[line("a"), line("b")], [line("c"), line("d")]], 3);
  assert.deepEqual(limited.hunks.map((hunk) => hunk.map((entry) => entry.text)), [["a", "b"], ["c"]]);
  assert.equal(limited.hiddenCount, 1);
  assert.equal(firstLinesOf([[line("a")]], 3).hiddenCount, 0);
});
