import type { ChatCounts } from "./board.ts";

export interface SavedCounts {
  readonly countedAt: number;
  readonly entries: readonly (readonly [string, ChatCounts])[];
}

export const NO_COUNTS: SavedCounts = { countedAt: 0, entries: [] };

const COUNTED_STATES: readonly (keyof ChatCounts)[] = ["permission", "question", "review", "running"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCountsEntry(value: unknown): boolean {
  if (!Array.isArray(value) || typeof value[0] !== "string") return false;
  const counts: unknown = value[1];
  return isRecord(counts) && COUNTED_STATES.every((state) => typeof counts[state] === "number");
}

export function isSavedCounts(value: unknown): value is SavedCounts {
  if (!isRecord(value) || typeof value.countedAt !== "number" || !Array.isArray(value.entries)) return false;
  return value.entries.every(isCountsEntry);
}
