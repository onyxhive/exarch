import type { AgentEvent } from "@desktop/agentEvents";
import type { DiffLineKind } from "@desktop/diffText";
import type { Step, TextEdit } from "@desktop/types";

export interface EditLine {
  kind: DiffLineKind;
  text: string;
}

export type EditHunk = EditLine[];

export interface FileEdits {
  path: string;
  name: string;
  folder: string;
  added: number;
  removed: number;
  hunks: EditHunk[];
  isClipped: boolean;
}

export type EditedStep = Pick<Step, "detail" | "isFailed" | "filePath" | "edits">;

const MAX_DIFF_CELLS = 250_000;
const CONTEXT_LINES = 2;
const SHOWN_FOLDER_DEPTH = 2;
const NEWLINE = "\n";

function linesOf(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\n$/, "").split(NEWLINE);
}

function sharedPrefixLength(left: string[], right: string[]): number {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) length += 1;
  return length;
}

function sharedSuffixLength(left: string[], right: string[], prefix: number): number {
  let length = 0;
  while (
    length < left.length - prefix &&
    length < right.length - prefix &&
    left[left.length - 1 - length] === right[right.length - 1 - length]
  ) {
    length += 1;
  }
  return length;
}

function replacedWhole(removed: string[], added: string[]): EditLine[] {
  return [
    ...removed.map((text): EditLine => ({ kind: "deletion", text })),
    ...added.map((text): EditLine => ({ kind: "addition", text })),
  ];
}

function commonLengths(removed: string[], added: string[]): number[][] {
  const table = Array.from({ length: removed.length + 1 }, () => new Array<number>(added.length + 1).fill(0));
  for (let row = removed.length - 1; row >= 0; row -= 1) {
    for (let column = added.length - 1; column >= 0; column -= 1) {
      table[row][column] =
        removed[row] === added[column]
          ? table[row + 1][column + 1] + 1
          : Math.max(table[row + 1][column], table[row][column + 1]);
    }
  }
  return table;
}

function alignedLines(removed: string[], added: string[]): EditLine[] {
  if (removed.length * added.length > MAX_DIFF_CELLS) return replacedWhole(removed, added);
  const table = commonLengths(removed, added);
  const lines: EditLine[] = [];
  let row = 0;
  let column = 0;
  while (row < removed.length && column < added.length) {
    if (removed[row] === added[column]) {
      lines.push({ kind: "context", text: removed[row] });
      row += 1;
      column += 1;
    } else if (table[row + 1][column] >= table[row][column + 1]) {
      lines.push({ kind: "deletion", text: removed[row++] });
    } else {
      lines.push({ kind: "addition", text: added[column++] });
    }
  }
  return [...lines, ...replacedWhole(removed.slice(row), added.slice(column))];
}

export function lineDiff(oldText: string, newText: string): EditLine[] {
  const before = linesOf(oldText);
  const after = linesOf(newText);
  const prefix = sharedPrefixLength(before, after);
  const suffix = sharedSuffixLength(before, after, prefix);
  const context = (text: string): EditLine => ({ kind: "context", text });
  return [
    ...before.slice(0, prefix).map(context),
    ...alignedLines(before.slice(prefix, before.length - suffix), after.slice(prefix, after.length - suffix)),
    ...before.slice(before.length - suffix).map(context),
  ];
}

function isNearChange(lines: EditLine[], at: number): boolean {
  const from = Math.max(0, at - CONTEXT_LINES);
  const to = Math.min(lines.length - 1, at + CONTEXT_LINES);
  for (let index = from; index <= to; index += 1) if (lines[index].kind !== "context") return true;
  return false;
}

export function hunksOf(lines: EditLine[]): EditHunk[] {
  const hunks: EditHunk[] = [];
  let current: EditHunk | null = null;
  for (let at = 0; at < lines.length; at += 1) {
    if (!isNearChange(lines, at)) {
      current = null;
      continue;
    }
    if (current === null) {
      current = [];
      hunks.push(current);
    }
    current.push(lines[at]);
  }
  return hunks;
}

function countOf(hunks: EditHunk[], kind: DiffLineKind): number {
  return hunks.reduce((total, hunk) => total + hunk.filter((line) => line.kind === kind).length, 0);
}

function pathParts(path: string): Pick<FileEdits, "name" | "folder"> {
  const parts = path.split("/").filter((part) => part !== "");
  return { name: parts.at(-1) ?? path, folder: parts.slice(-1 - SHOWN_FOLDER_DEPTH, -1).join("/") };
}

function hunksOfEdits(edits: TextEdit[]): EditHunk[] {
  return edits.flatMap((edit) => hunksOf(lineDiff(edit.oldText, edit.newText)));
}

export function fileEditsOf(steps: readonly EditedStep[]): FileEdits[] {
  const byPath = new Map<string, FileEdits>();
  for (const step of steps) {
    if (step.isFailed || !step.edits?.length) continue;
    const path = step.filePath ?? step.detail;
    const known = byPath.get(path) ?? { path, ...pathParts(path), added: 0, removed: 0, hunks: [], isClipped: false };
    const hunks = [...known.hunks, ...hunksOfEdits(step.edits)];
    const isClipped = known.isClipped || step.edits.some((edit) => edit.isClipped);
    const counts = { added: countOf(hunks, "addition"), removed: countOf(hunks, "deletion") };
    byPath.set(path, { ...known, ...counts, hunks, isClipped });
  }
  return [...byPath.values()];
}

export function editedStepsOf(events: readonly AgentEvent[]): EditedStep[] {
  const failed = new Set(
    events.flatMap((event) => (event.kind === "toolFinished" && event.isError ? [event.toolUseId] : [])),
  );
  return events.flatMap((event): EditedStep[] => {
    if (event.kind !== "toolStarted" || !event.summary.edits) return [];
    const { detail, filePath, edits } = event.summary;
    return [{ detail, filePath, edits, isFailed: failed.has(event.toolUseId) }];
  });
}

export function totalsOf(files: readonly FileEdits[]): { added: number; removed: number } {
  return {
    added: files.reduce((total, file) => total + file.added, 0),
    removed: files.reduce((total, file) => total + file.removed, 0),
  };
}

export function firstLinesOf(hunks: readonly EditHunk[], limit: number): { hunks: EditHunk[]; hiddenCount: number } {
  const shown: EditHunk[] = [];
  let room = limit;
  for (const hunk of hunks) {
    if (room <= 0) break;
    shown.push(hunk.slice(0, room));
    room -= hunk.length;
  }
  const total = hunks.reduce((sum, hunk) => sum + hunk.length, 0);
  return { hunks: shown, hiddenCount: Math.max(0, total - limit) };
}
