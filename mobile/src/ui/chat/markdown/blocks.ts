import { parseInline, type Inline } from "./inline.ts";

export type HeadingLevel = 1 | 2 | 3;
export type CellAlign = "left" | "center" | "right";
export type Cell = readonly Inline[];

export interface ListItem {
  readonly isDone: boolean | null;
  readonly blocks: readonly Block[];
}

export type Block =
  | { readonly kind: "paragraph"; readonly content: readonly Inline[] }
  | { readonly kind: "heading"; readonly level: HeadingLevel; readonly content: readonly Inline[] }
  | { readonly kind: "code"; readonly language: string; readonly source: string; readonly lineCount: number }
  | {
      readonly kind: "table";
      readonly aligns: readonly CellAlign[];
      readonly head: readonly Cell[];
      readonly rows: readonly (readonly Cell[])[];
    }
  | { readonly kind: "rule" }
  | { readonly kind: "image"; readonly src: string; readonly alt: string }
  | { readonly kind: "quote"; readonly blocks: readonly Block[] }
  | { readonly kind: "list"; readonly firstNumber: number | null; readonly items: readonly ListItem[] };

export interface PlacedBlock {
  readonly block: Block;
  readonly startLine: number;
}

interface Parsed {
  readonly block: Block;
  readonly nextLine: number;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const QUOTE = /^ {0,3}>/;
const QUOTE_MARK = /^ {0,3}> ?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:(\s+)(.*)|)$/;
const ITEM_AFTER_TEXT = /^ {0,3}([-*+]|1[.)])\s+\S/;
const DASHES = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const TASK = /^\[([ xX])\]\s+/;
const DEEPEST_HEADING = 3;

function isNumbered(marker: string): boolean {
  return /\d/.test(marker);
}

function isBlankLine(line: string | undefined): boolean {
  return line === undefined || line.trim() === "";
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

export function fenceOf(line: string): { marker: string; info: string } | null {
  const found = FENCE.exec(line);
  if (!found || (found[1][0] === "`" && found[2].includes("`"))) return null;
  return { marker: found[1], info: found[2] };
}

function closesFence(line: string, marker: string): boolean {
  const fence = FENCE.exec(line);
  return (
    fence !== null && fence[1][0] === marker[0] && fence[1].length >= marker.length && fence[2].trim() === ""
  );
}

export function openFenceIn(lines: readonly string[]): string | null {
  let open: string | null = null;
  for (const line of lines) {
    if (open === null) open = fenceOf(line)?.marker ?? null;
    else if (closesFence(line, open)) open = null;
  }
  return open;
}

export function isRule(line: string): boolean {
  return RULE.test(line);
}

export function cellsOf(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/([^\\]|^)\|$/, "$1");
  const cells: string[] = [];
  let cell = "";
  let isInCode = false;
  for (let at = 0; at < inner.length; at += 1) {
    if (inner[at] === "\\" && inner[at + 1] === "|") {
      cell += "|";
      at += 1;
      continue;
    }
    if (inner[at] === "`") isInCode = !isInCode;
    if (inner[at] === "|" && !isInCode) {
      cells.push(cell.trim());
      cell = "";
    } else cell += inner[at];
  }
  return [...cells, cell.trim()];
}

export function startsTable(line: string, next: string | undefined): boolean {
  return (
    next !== undefined &&
    line.includes("|") &&
    next.includes("|") &&
    DASHES.test(next) &&
    cellsOf(line).length === cellsOf(next).length
  );
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    FENCE.test(line) ||
    RULE.test(line) ||
    HEADING.test(line) ||
    QUOTE.test(line) ||
    ITEM_AFTER_TEXT.test(line) ||
    startsTable(line, next)
  );
}

function parseFence(lines: readonly string[], at: number): Parsed | null {
  const fence = fenceOf(lines[at]);
  if (!fence) return null;
  const indent = indentOf(lines[at]);
  const source: string[] = [];
  let next = at + 1;
  while (next < lines.length && !closesFence(lines[next], fence.marker)) {
    source.push(lines[next].slice(Math.min(indent, indentOf(lines[next]))));
    next += 1;
  }
  const language = (fence.info.trim().split(/\s+/)[0] ?? "").replace(/[^\w+#.-]/g, "");
  const block: Block = { kind: "code", language, source: source.join("\n"), lineCount: source.length };
  return { block, nextLine: next + 1 };
}

function parseHeading(lines: readonly string[], at: number): Parsed | null {
  const found = HEADING.exec(lines[at]);
  if (!found) return null;
  const level = Math.min(found[1].length, DEEPEST_HEADING) as HeadingLevel;
  return { block: { kind: "heading", level, content: parseInline(found[2]) }, nextLine: at + 1 };
}

function parseRule(lines: readonly string[], at: number): Parsed | null {
  return isRule(lines[at]) ? { block: { kind: "rule" }, nextLine: at + 1 } : null;
}

function parseQuote(lines: readonly string[], at: number): Parsed | null {
  if (!QUOTE.test(lines[at])) return null;
  const quoted: string[] = [];
  let next = at;
  while (
    next < lines.length &&
    !isBlankLine(lines[next]) &&
    (QUOTE.test(lines[next]) || !startsBlock(lines[next], lines[next + 1]))
  ) {
    quoted.push(lines[next].replace(QUOTE_MARK, ""));
    next += 1;
  }
  return { block: { kind: "quote", blocks: parseBlocks(quoted) }, nextLine: next };
}

function alignOf(dashes: string): CellAlign {
  if (/^:-+:$/.test(dashes)) return "center";
  return dashes.endsWith(":") ? "right" : "left";
}

function parseTable(lines: readonly string[], at: number): Parsed | null {
  if (!startsTable(lines[at], lines[at + 1])) return null;
  const head = cellsOf(lines[at]).map(parseInline);
  const aligns = cellsOf(lines[at + 1]).map(alignOf);
  const rows: Cell[][] = [];
  let next = at + 2;
  while (next < lines.length && !isBlankLine(lines[next]) && lines[next].includes("|")) {
    const cells = cellsOf(lines[next]);
    rows.push(head.map((_, column) => parseInline(cells[column] ?? "")));
    next += 1;
  }
  return { block: { kind: "table", aligns, head, rows }, nextLine: next };
}

function itemOf(lines: readonly string[]): ListItem {
  const task = TASK.exec(lines[0]);
  if (!task) return { isDone: null, blocks: parseBlocks(lines) };
  return { isDone: task[1] !== " ", blocks: parseBlocks([lines[0].slice(task[0].length), ...lines.slice(1)]) };
}

function nextFilledLine(lines: readonly string[], from: number): number {
  let at = from;
  while (at < lines.length && isBlankLine(lines[at])) at += 1;
  return at;
}

interface ItemLines {
  readonly lines: string[];
  readonly nextLine: number;
}

function itemLines(lines: readonly string[], at: number, marker: RegExpExecArray, base: number): ItemLines {
  const numeral = marker[2];
  const contentIndent = numeral.length + (marker[3] ?? " ").length;
  const deepest = base + Math.min(contentIndent, isNumbered(numeral) ? numeral.length + 1 : 2);
  const collected = [marker[4] ?? ""];
  let next = at + 1;
  while (next < lines.length) {
    const line = lines[next];
    if (isBlankLine(line)) {
      const following = lines[next + 1];
      if (isBlankLine(following) || indentOf(following) < base + 2) break;
      collected.push("");
    } else if (indentOf(line) >= base + 2) {
      collected.push(line.slice(Math.min(indentOf(line), deepest)));
    } else if (
      !isBlankLine(collected[collected.length - 1]) &&
      !startsBlock(line, lines[next + 1]) &&
      !ITEM.test(line)
    ) {
      collected.push(line.trim());
    } else break;
    next += 1;
  }
  return { lines: collected, nextLine: next };
}

function parseList(lines: readonly string[], at: number): Parsed | null {
  const first = ITEM.exec(lines[at]);
  if (!first) return null;
  const base = first[1].length;
  const isOrdered = isNumbered(first[2]);
  const items: ListItem[] = [];
  let next = at;
  while (next < lines.length) {
    const marker = ITEM.exec(lines[next]);
    if (!marker || isRule(lines[next]) || isNumbered(marker[2]) !== isOrdered) break;
    if (marker[1].length < base || marker[1].length > base + 1) break;
    const item = itemLines(lines, next, marker, base);
    items.push(itemOf(item.lines));
    next = item.nextLine;
    const resumed = nextFilledLine(lines, next);
    const sibling = resumed > next && resumed < lines.length ? ITEM.exec(lines[resumed]) : null;
    if (sibling && sibling[1].length === base && isNumbered(sibling[2]) === isOrdered) next = resumed;
  }
  const firstNumber = isOrdered ? Number.parseInt(first[2], 10) : null;
  return { block: { kind: "list", firstNumber, items }, nextLine: next };
}

function parseParagraph(lines: readonly string[], at: number): Parsed {
  const text = [lines[at].trimStart()];
  let next = at + 1;
  while (next < lines.length && !isBlankLine(lines[next]) && !startsBlock(lines[next], lines[next + 1])) {
    text.push(lines[next].trimStart());
    next += 1;
  }
  const content = parseInline(text.join("\n").trimEnd());
  const only = content.length === 1 ? content[0] : null;
  const block: Block =
    only?.kind === "image" ? { kind: "image", src: only.src, alt: only.alt } : { kind: "paragraph", content };
  return { block, nextLine: next };
}

const PARSERS = [parseFence, parseHeading, parseRule, parseQuote, parseTable, parseList];

function parseAt(lines: readonly string[], at: number): Parsed {
  for (const parse of PARSERS) {
    const parsed = parse(lines, at);
    if (parsed) return parsed;
  }
  return parseParagraph(lines, at);
}

export function placedBlocks(lines: readonly string[]): PlacedBlock[] {
  const placed: PlacedBlock[] = [];
  let at = nextFilledLine(lines, 0);
  while (at < lines.length) {
    const { block, nextLine } = parseAt(lines, at);
    placed.push({ block, startLine: at });
    at = nextFilledLine(lines, nextLine);
  }
  return placed;
}

function parseBlocks(lines: readonly string[]): Block[] {
  return placedBlocks(lines).map(({ block }) => block);
}
