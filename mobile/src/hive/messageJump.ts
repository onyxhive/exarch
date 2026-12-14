import { lineItemId } from "../../../src/feedItemIds.ts";

export const MAX_JUMP_PAGES = 10;
export const MISSING_MESSAGE_NOTE = "Couldn't find that message. Showing the latest.";

interface Identified {
  readonly id: string;
}

export interface HistoryProgress {
  readonly isLoading: boolean;
  readonly hasOlder: boolean;
}

export interface JumpSearch {
  readonly lineId: string;
  readonly items: readonly Identified[];
  readonly pagesLoaded: number;
  readonly history: HistoryProgress;
}

export type JumpStep =
  | { readonly kind: "wait" }
  | { readonly kind: "loadOlder" }
  | { readonly kind: "found"; readonly itemId: string }
  | { readonly kind: "missing" };

const WAIT: JumpStep = { kind: "wait" };
const LOAD_OLDER: JumpStep = { kind: "loadOlder" };
const MISSING: JumpStep = { kind: "missing" };

export function jumpStep(search: JumpSearch): JumpStep {
  const { lineId, items, pagesLoaded, history } = search;
  if (history.isLoading) return WAIT;
  const itemId = lineItemId(lineId);
  if (items.some((item) => item.id === itemId)) return { kind: "found", itemId };
  if (!history.hasOlder || pagesLoaded >= MAX_JUMP_PAGES) return MISSING;
  return LOAD_OLDER;
}
