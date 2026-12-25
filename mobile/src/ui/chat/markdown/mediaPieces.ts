import { mediaKindOf, mediaPathOf, type MediaKind } from "../../../../../src/chatMedia.ts";
import type { Block } from "./blocks.ts";
import type { Inline } from "./inline.ts";

export interface MediaContent {
  readonly kind: "media";
  readonly mediaKind: MediaKind;
  readonly path: string;
  readonly caption: string;
  readonly isWritten: boolean;
}

type TextBlock = Extract<Block, { kind: "paragraph" | "heading" }>;
type Run = readonly Inline[];

function mediaOf(src: string, caption: string): MediaContent | null {
  const path = mediaPathOf(src);
  const mediaKind = path === null ? null : mediaKindOf(path);
  if (path === null || mediaKind === null) return null;
  return { kind: "media", mediaKind, path, caption: caption.trim(), isWritten: false };
}

function isMedia(piece: Inline | Run | MediaContent): piece is MediaContent {
  return "kind" in piece && piece.kind === "media";
}

function runsOf(nodes: readonly Inline[]): (Run | MediaContent)[] {
  const runs: (Run | MediaContent)[] = [];
  let run: Inline[] = [];
  const closeRun = () => {
    if (run.length > 0) runs.push(run);
    run = [];
  };
  for (const piece of nodes.flatMap(piecesOf)) {
    if (!isMedia(piece)) {
      run.push(piece);
      continue;
    }
    closeRun();
    runs.push(piece);
  }
  closeRun();
  return runs;
}

function piecesOf(node: Inline): readonly (Inline | MediaContent)[] {
  if (node.kind === "image") return [mediaOf(node.src, node.alt) ?? node];
  if (!("children" in node)) return [node];
  return runsOf(node.children).map((run) => (isMedia(run) ? run : { ...node, children: run }));
}

function trimmed(run: Run, isStart: boolean, isEnd: boolean): Run {
  return run.flatMap((node, index): Run => {
    const isFirst = isStart && index === 0;
    const isLast = isEnd && index === run.length - 1;
    if (node.kind === "text") {
      const text = isFirst ? node.text.trimStart() : node.text;
      const kept = isLast ? text.trimEnd() : text;
      return kept === "" ? [] : [{ ...node, text: kept }];
    }
    if (!("children" in node)) return [node];
    const children = trimmed(node.children, isFirst, isLast);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}

function splitText(block: TextBlock): readonly (TextBlock | MediaContent)[] {
  const runs = runsOf(block.content);
  if (!runs.some(isMedia)) return [block];
  return runs.flatMap((run): readonly (TextBlock | MediaContent)[] => {
    if (isMedia(run)) return [run];
    const content = trimmed(run, true, true);
    return content.length > 0 ? [{ ...block, content }] : [];
  });
}

export function withMediaApart<B extends Block>(block: B): readonly (B | TextBlock | MediaContent)[] {
  switch (block.kind) {
    case "image":
      return [mediaOf(block.src, block.alt) ?? block];
    case "paragraph":
    case "heading":
      return splitText(block);
    case "table":
      return [block, ...[block.head, ...block.rows].flat(2).flatMap(piecesOf).filter(isMedia)];
    default:
      return [block];
  }
}
