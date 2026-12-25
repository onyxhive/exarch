import type { Block, ListItem } from "./blocks.ts";
import { withMediaApart, type MediaContent } from "./mediaPieces.ts";

export type LeafContent = Exclude<Block, { kind: "quote" | "list" }> | MediaContent;

export type MarkerShape = "dot" | "ring" | "square";

export type Marker =
  | { readonly kind: "bullet"; readonly shape: MarkerShape; readonly left: number }
  | { readonly kind: "number"; readonly value: number; readonly left: number }
  | { readonly kind: "task"; readonly isDone: boolean; readonly left: number };

export interface QuoteBar {
  readonly left: number;
  readonly isStart: boolean;
  readonly isEnd: boolean;
}

export interface Leaf {
  readonly content: LeafContent;
  readonly gap: number;
  readonly inset: number;
  readonly isWide: boolean;
  readonly isSoft: boolean;
  readonly markers: readonly Marker[];
  readonly bars: readonly QuoteBar[];
}

interface Surroundings {
  readonly inset: number;
  readonly listDepth: number;
  readonly isQuoted: boolean;
}

const BLOCK_GAP = 15;
const AFTER_WIDE_GAP = 18;
const ITEM_GAP = 7;
const RULE_GAP = 28;
const GAP_BEFORE_HEADING = { 1: 34, 2: 30, 3: 24 } as const;
const GAP_AFTER_HEADING = { 1: 10, 2: 8, 3: 6 } as const;
const QUOTE_INSET = 18;
const BULLET_INSET = 24;
const NUMBER_INSET = 28;
const TASK_INSET = 32;
const NUMERAL_WIDTH = 9;
const SHORT_NUMERALS = 1;
const SHAPES: readonly MarkerShape[] = ["dot", "ring", "square"];
const TOP_LEVEL: Surroundings = { inset: 0, listDepth: 0, isQuoted: false };
const EMPTY_LINE: Block = { kind: "paragraph", content: [] };

function isWideContent(block: Block): boolean {
  return block.kind === "code" || block.kind === "table" || block.kind === "image";
}

export function gapBetween(previous: Block | null, next: Block): number {
  if (!previous) return 0;
  if (previous.kind === "rule" || next.kind === "rule") return RULE_GAP;
  if (previous.kind === "heading") return GAP_AFTER_HEADING[previous.level];
  if (next.kind === "heading") return GAP_BEFORE_HEADING[next.level];
  return isWideContent(previous) ? AFTER_WIDE_GAP : BLOCK_GAP;
}

function withGap(leaves: readonly Leaf[], gap: number): Leaf[] {
  return leaves.map((leaf, index) => (index === 0 ? { ...leaf, gap } : leaf));
}

function quoteLeaves(blocks: readonly Block[], around: Surroundings): Leaf[] {
  const inside = { ...around, inset: around.inset + QUOTE_INSET, isQuoted: true };
  const leaves = blocks.flatMap((block, index) => {
    const gap = index === 0 ? 0 : BLOCK_GAP;
    return withGap(leavesOf(block, inside), gap);
  });
  return leaves.map((leaf, index) => ({
    ...leaf,
    bars: [{ left: around.inset, isStart: index === 0, isEnd: index === leaves.length - 1 }, ...leaf.bars],
  }));
}

function itemInset(item: ListItem, lastNumber: number | null): number {
  if (item.isDone !== null) return TASK_INSET;
  if (lastNumber === null) return BULLET_INSET;
  return NUMBER_INSET + Math.max(0, String(lastNumber).length - SHORT_NUMERALS - 1) * NUMERAL_WIDTH;
}

function markerOf(item: ListItem, number: number | null, around: Surroundings): Marker {
  const { inset: left, listDepth } = around;
  if (item.isDone !== null) return { kind: "task", isDone: item.isDone, left };
  if (number !== null) return { kind: "number", value: number, left };
  return { kind: "bullet", shape: SHAPES[Math.min(listDepth, SHAPES.length - 1)], left };
}

function itemLeaves(item: ListItem, marker: Marker, inside: Surroundings): Leaf[] {
  const blocks: readonly Block[] = item.blocks.length > 0 ? item.blocks : [EMPTY_LINE];
  const leaves = blocks.flatMap((block, index) => withGap(leavesOf(block, inside), index === 0 ? 0 : ITEM_GAP));
  return leaves.map((leaf, index) =>
    index === 0
      ? { ...leaf, markers: [marker, ...leaf.markers], isSoft: leaf.isSoft || item.isDone === true }
      : leaf,
  );
}

function withRoomAfterMedia(leaves: readonly Leaf[]): Leaf[] {
  return leaves.map((leaf, index) =>
    leaves[index - 1]?.content.kind === "media" ? { ...leaf, gap: Math.max(leaf.gap, BLOCK_GAP) } : leaf,
  );
}

function listLeaves(list: Extract<Block, { kind: "list" }>, around: Surroundings): Leaf[] {
  const { firstNumber, items } = list;
  const lastNumber = firstNumber === null ? null : firstNumber + items.length - 1;
  const leaves = items.flatMap((item, index) => {
    const number = firstNumber === null ? null : firstNumber + index;
    const inside = {
      ...around,
      inset: around.inset + itemInset(item, lastNumber),
      listDepth: around.listDepth + 1,
    };
    return withGap(itemLeaves(item, markerOf(item, number, around), inside), index === 0 ? 0 : ITEM_GAP);
  });
  return withRoomAfterMedia(leaves);
}

export function leavesOf(block: Block, around: Surroundings = TOP_LEVEL): Leaf[] {
  if (block.kind === "quote") return quoteLeaves(block.blocks, around);
  if (block.kind === "list") return listLeaves(block, around);
  return withMediaApart(block).map((content, index) => ({
    content,
    gap: index === 0 ? 0 : BLOCK_GAP,
    inset: around.inset,
    isWide: around.inset === 0 && (content.kind === "code" || content.kind === "table"),
    isSoft: around.isQuoted,
    markers: [],
    bars: [],
  }));
}

export function leavesAfter(previous: Block | null, block: Block): Leaf[] {
  return withGap(leavesOf(block), gapBetween(previous, block));
}
