import type { MessageNode, UserPart } from "./userParts.ts";

type TextPart = Extract<UserPart, { kind: "text" }>;

export interface ShownMessage {
  readonly parts: readonly UserPart[];
  readonly isCut: boolean;
}

const LINE_CHARACTERS = 32;
const SHOWN_LINES = 12;
const SPARED_LINES = 4;
const MOST_CODE_LINES = 8;
const PIECE_LINES = 30;
const CONTINUES: MessageNode = { kind: "text", text: "…" };
const LOW_SURROGATE = /[\uDC00-\uDFFF]/;

function plainText(part: TextPart): string {
  return part.nodes.map((node) => node.text).join("");
}

function rowsOf(length: number): number {
  return Math.max(1, Math.ceil(length / LINE_CHARACTERS));
}

function linesIn(part: UserPart): number {
  if (part.kind === "code") return Math.min(part.lineCount, MOST_CODE_LINES);
  return plainText(part)
    .split("\n")
    .reduce((total, line) => total + rowsOf(line.length), 0);
}

function wordEnd(text: string, lineStart: number, limit: number): number {
  const space = text.lastIndexOf(" ", limit);
  if (space > lineStart) return space;
  return LOW_SURROGATE.test(text.charAt(limit)) ? limit - 1 : limit;
}

function endOfLines(text: string, start: number, count: number): number {
  let room = count;
  let lineStart = start;
  for (;;) {
    const newline = text.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const rows = rowsOf(lineEnd - lineStart);
    if (rows > room) return wordEnd(text, lineStart, lineStart + room * LINE_CHARACTERS);
    room -= rows;
    if (newline === -1 || room === 0) return lineEnd;
    lineStart = newline + 1;
  }
}

function nodesBetween(nodes: readonly MessageNode[], start: number, end: number): MessageNode[] {
  const between: MessageNode[] = [];
  let nodeStart = 0;
  for (const node of nodes) {
    const text = node.text.slice(Math.max(0, start - nodeStart), Math.max(0, end - nodeStart));
    if (text !== "") between.push(text === node.text ? node : { ...node, text });
    nodeStart += node.text.length;
  }
  return between;
}

function beginningOf(part: TextPart, lines: number): TextPart {
  const text = plainText(part);
  const end = endOfLines(text, 0, lines);
  if (end === text.length) return part;
  const shownLength = text.slice(0, end).trimEnd().length;
  return { kind: "text", nodes: [...nodesBetween(part.nodes, 0, shownLength), CONTINUES] };
}

export function shownMessage(parts: readonly UserPart[]): ShownMessage {
  const total = parts.reduce((lines, part) => lines + linesIn(part), 0);
  if (total <= SHOWN_LINES + SPARED_LINES) return { parts, isCut: false };
  const shown: UserPart[] = [];
  let room = SHOWN_LINES;
  for (const part of parts) {
    if (room <= 0) break;
    shown.push(part.kind === "text" ? beginningOf(part, room) : part);
    room -= linesIn(part);
  }
  const isCut = shown.length < parts.length || shown.at(-1) !== parts.at(-1);
  return { parts: shown, isCut };
}

function textPieces(part: TextPart): TextPart[] {
  const text = plainText(part);
  const pieces: TextPart[] = [];
  let start = 0;
  while (start < text.length) {
    const end = endOfLines(text, start, PIECE_LINES);
    pieces.push({ kind: "text", nodes: nodesBetween(part.nodes, start, end) });
    start = /\s/.test(text.charAt(end)) ? end + 1 : end;
  }
  return pieces;
}

export function messagePieces(parts: readonly UserPart[]): UserPart[] {
  return parts.flatMap((part): UserPart[] => (part.kind === "text" ? textPieces(part) : [part]));
}
