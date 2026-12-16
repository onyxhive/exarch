import type { Inline } from "./markdown/inline.ts";

export type MessageNode = Extract<Inline, { kind: "text" | "code" }>;

export type UserPart =
  | { readonly kind: "text"; readonly nodes: readonly MessageNode[] }
  | { readonly kind: "code"; readonly language: string; readonly source: string; readonly lineCount: number };

const FENCED = /^ {0,3}```([^\n]*)\n([\s\S]*?)\n? {0,3}```[ \t]*$/m;
const INLINE_CODE = /(`[^`\n]+`)/;
const EDGE_LINES = /^\n+|\n+$/g;
const PIECES_PER_FENCE = 3;

function textPart(text: string): UserPart[] {
  const trimmed = text.replace(EDGE_LINES, "");
  if (trimmed === "") return [];
  const nodes = trimmed
    .split(INLINE_CODE)
    .filter((piece) => piece !== "")
    .map((piece): MessageNode =>
      INLINE_CODE.test(piece) ? { kind: "code", text: piece.slice(1, -1) } : { kind: "text", text: piece },
    );
  return [{ kind: "text", nodes }];
}

export function userParts(text: string): UserPart[] {
  const pieces = text.split(new RegExp(FENCED, "m"));
  const parts: UserPart[] = [];
  for (let at = 0; at < pieces.length; at += PIECES_PER_FENCE) {
    parts.push(...textPart(pieces[at]));
    const source = pieces[at + 2];
    if (source === undefined) continue;
    const language = pieces[at + 1].trim().split(/\s+/)[0] ?? "";
    parts.push({ kind: "code", language, source, lineCount: source.split("\n").length });
  }
  return parts;
}
