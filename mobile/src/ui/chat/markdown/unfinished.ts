import { fenceOf, isRule, openFenceIn, startsTable } from "./blocks.ts";
import { delimiterAt, isWordy } from "./inline.ts";

const FENCE_BEGINNING = /^\s*(`+|~+)[^`~\s]*$/;
const BARE_MARKER = /^\s*(#{1,6}|[-*+_]+|\d{1,9}[.)]?|>|[-*+]\s+\[[ xX]?\]?)\s*$/;
const TABLE_LINE = /^\s*\|/;
const HALF_IMAGE = /!\[[^\]]*(\]\([^)\n]*|\])?$/;
const HALF_LINK = /\[([^\]\n]*)(\]\([^)\n]*|\])?$/;
const HANGING_DELIMITER = /(^|[^\\*_~`])([*_~]+|`+)$/;

function withoutTrailingBlanks(lines: readonly string[]): readonly string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(0, end);
}

function insideFence(settled: readonly string[], last: string, fence: string): string[] {
  const isClosing = /^\s*[`~]+\s*$/.test(last);
  return isClosing || last === "" ? [...settled, fence] : [...settled, last, fence];
}

function startOfTable(lines: readonly string[]): number {
  let start = lines.length;
  while (start > 0 && TABLE_LINE.test(lines[start - 1])) start -= 1;
  return start;
}

function withWholeTableRows(lines: readonly string[]): readonly string[] {
  const start = startOfTable(lines);
  const isLastRowHalf = !/\|\s*$/.test(lines[lines.length - 1]);
  const rows = isLastRowHalf ? lines.slice(start, -1) : lines.slice(start);
  const isTable = rows.length > 1 && startsTable(rows[0], rows[1]);
  return isTable ? [...lines.slice(0, start), ...rows] : withClosedMarks(lines.slice(0, start));
}

function withoutHalfMarks(text: string): string {
  let current = text.replace(HALF_IMAGE, "").replace(/!$/, "").replace(HALF_LINK, "$1").replace(/\\$/, "");
  for (;;) {
    const shorter = current.trimEnd().replace(HANGING_DELIMITER, "$1");
    if (shorter === current) return current;
    current = shorter;
  }
}

function openMarks(text: string): string[] {
  const open: string[] = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "\\") {
      at += 1;
      continue;
    }
    if (text[at] === "`") {
      const ticks = /^`+/.exec(text.slice(at))?.[0] ?? "`";
      const end = text.indexOf(ticks, at + ticks.length);
      if (end < 0) return [...open, ticks];
      at = end + ticks.length - 1;
      continue;
    }
    const delimiter = delimiterAt(text, at);
    if (!delimiter) continue;
    const before = text[at - 1];
    const after = text[at + delimiter.length];
    const isInsideWord = delimiter[0] === "_" && isWordy(before) && isWordy(after);
    if (!isInsideWord) {
      if (open.at(-1) === delimiter && /\S/.test(before ?? " ")) open.pop();
      else if (/\S/.test(after ?? " ")) open.push(delimiter);
    }
    at += delimiter.length - 1;
  }
  return open;
}

function startOfParagraph(lines: readonly string[]): number {
  let start = lines.length - 1;
  while (start > 0 && lines[start - 1].trim() !== "") start -= 1;
  return start;
}

function withClosedMarks(lines: readonly string[]): readonly string[] {
  const filled = withoutTrailingBlanks(lines);
  const last = filled.at(-1);
  if (last === undefined || fenceOf(last) || isRule(last) || TABLE_LINE.test(last)) return filled;
  const start = startOfParagraph(filled);
  const text = withoutHalfMarks(filled.slice(start).join("\n"));
  const closed = `${text}${openMarks(text).reverse().join("")}`;
  return [...filled.slice(0, start), ...closed.split("\n")];
}

export function withEndingTidied(lines: readonly string[]): readonly string[] {
  const settled = lines.slice(0, -1);
  const last = lines.at(-1) ?? "";
  const fence = openFenceIn(settled);
  if (fence) return insideFence(settled, last, fence);
  const isMarkerOnly = FENCE_BEGINNING.test(last) || BARE_MARKER.test(last);
  const readable = withoutTrailingBlanks(isMarkerOnly ? settled : lines);
  const isParagraphOver = last.trim() === "" && settled.at(-1)?.trim() === "";
  if (readable.length === 0 || isParagraphOver) return readable;
  return TABLE_LINE.test(readable[readable.length - 1]) ? withWholeTableRows(readable) : withClosedMarks(readable);
}
