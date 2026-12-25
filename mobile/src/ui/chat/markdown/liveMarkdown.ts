import { placedBlocks, type Block, type PlacedBlock } from "./blocks.ts";
import { leavesAfter, type Leaf } from "./leaves.ts";
import { withEndingTidied } from "./unfinished.ts";

const BLOCKS_STILL_OPEN = 2;
const TAB = /\t/g;
const SPACES = "    ";

function readableLines(source: string): string[] {
  return source.split("\n").map((line) => line.replace(/\r$/, "").replace(TAB, SPACES));
}

function isSame(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => isSame(left[key as keyof typeof left], right[key as keyof typeof right]))
  );
}

function reusing(previous: readonly Leaf[], next: readonly Leaf[]): Leaf[] {
  return next.map((leaf, index) => (isSame(previous[index], leaf) ? previous[index] : leaf));
}

function withMediaWritten(leaf: Leaf, isWritten: boolean): Leaf {
  const { content } = leaf;
  if (content.kind !== "media" || content.isWritten === isWritten) return leaf;
  return { ...leaf, content: { ...content, isWritten } };
}

function lengthOfLines(source: string, count: number): number {
  let end = 0;
  for (let line = 0; line < count; line += 1) end = source.indexOf("\n", end) + 1;
  return end;
}

export class LiveMarkdown {
  private source = "";
  private isComplete = false;
  private settledSource = "";
  private settledLeaves: readonly Leaf[] = [];
  private lastSettled: Block | null = null;
  private leaves: readonly Leaf[] = [];

  leavesFor(source: string, isComplete: boolean): readonly Leaf[] {
    if (source === this.source && isComplete === this.isComplete) return this.leaves;
    if (!source.startsWith(this.settledSource)) this.forgetSettled();
    this.source = source;
    this.isComplete = isComplete;
    const rest = source.slice(this.settledSource.length);
    const lines = readableLines(rest);
    const placed = placedBlocks(isComplete ? lines : withEndingTidied(lines));
    const open = this.settle(rest, placed, isComplete);
    const leaves = [...this.settledLeaves, ...this.leavesOfAll(open)];
    this.leaves = reusing(this.leaves, leaves.map((leaf) => withMediaWritten(leaf, isComplete)));
    this.settledLeaves = this.leaves.slice(0, this.settledLeaves.length);
    return this.leaves;
  }

  private forgetSettled(): void {
    this.settledSource = "";
    this.settledLeaves = [];
    this.lastSettled = null;
  }

  private settle(rest: string, placed: readonly PlacedBlock[], isComplete: boolean): readonly PlacedBlock[] {
    const settledCount = isComplete ? 0 : Math.max(0, placed.length - BLOCKS_STILL_OPEN);
    if (settledCount === 0) return placed;
    const settled = placed.slice(0, settledCount);
    this.settledLeaves = [...this.settledLeaves, ...this.leavesOfAll(settled)];
    this.lastSettled = settled[settled.length - 1].block;
    this.settledSource += rest.slice(0, lengthOfLines(rest, placed[settledCount].startLine));
    return placed.slice(settledCount);
  }

  private leavesOfAll(placed: readonly PlacedBlock[]): Leaf[] {
    return placed.flatMap(({ block }, index) =>
      leavesAfter(index === 0 ? this.lastSettled : placed[index - 1].block, block),
    );
  }
}

export function markdownLeaves(source: string): readonly Leaf[] {
  return new LiveMarkdown().leavesFor(source, true);
}
