import { plainText, type Inline } from "./markdown/inline.ts";

type Cell = readonly Inline[];

interface TableText {
  readonly head: readonly Cell[];
  readonly rows: readonly (readonly Cell[])[];
}

const FONT_SIZE = 15;
const NARROW = 0.36;
const REGULAR = 0.6;
const DIGIT = 0.63;
const WIDE = 0.8;
const FULL = 1;
const SLACK = 4;
const MIN_WIDTH = 24;
export const MAX_CELL_WIDTH = 236;

function characterWidth(character: string): number {
  if (/[\s.,:;|!'"()[\]{}iljtfrI]/.test(character)) return NARROW;
  if (/[mMW@]/.test(character)) return FULL;
  if (/[0-9]/.test(character)) return DIGIT;
  if (/[A-Zw%&]/.test(character)) return WIDE;
  return character.charCodeAt(0) > 0x2e80 ? FULL : REGULAR;
}

function codeLength(cell: Cell): number {
  return cell.reduce((total, node) => total + (node.kind === "code" ? node.text.length : 0), 0);
}

function cellWidth(cell: Cell): number {
  const text = plainText(cell);
  const ems = [...text].reduce((total, character) => total + characterWidth(character), 0);
  const asCode = codeLength(cell) * REGULAR;
  return Math.max(ems, asCode) * FONT_SIZE;
}

export function columnWidths({ head, rows }: TableText, fontScale: number): number[] {
  return head.map((title, column) => {
    const widest = Math.max(cellWidth(title), ...rows.map((row) => cellWidth(row[column] ?? [])));
    return Math.min(MAX_CELL_WIDTH, Math.max(MIN_WIDTH, widest) + SLACK) * fontScale;
  });
}

export function spreadOver(widths: readonly number[], available: number): number[] {
  const total = widths.reduce((sum, width) => sum + width, 0);
  if (total >= available || total === 0) return [...widths];
  const extra = (available - total) / widths.length;
  return widths.map((width) => width + extra);
}
