import type { ChatCounts } from "./board.ts";

export interface ScopeCount {
  readonly counts: ChatCounts;
  readonly countedAt: number;
}

export type CountsByScope = ReadonlyMap<string, ScopeCount>;

type CountEntry = readonly [string, ScopeCount];
type UntimedEntry = readonly [string, ChatCounts];

interface UntimedCounts {
  readonly entries: readonly UntimedEntry[];
}

export type StoredCounts = readonly CountEntry[] | UntimedCounts;

export const NO_COUNTS: CountsByScope = new Map();

const UNKNOWN_TIME = 0;
const MAX_SAVED_SCOPES = 100;
const COUNTED_STATES: readonly (keyof ChatCounts)[] = ["permission", "question", "review", "running"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCounts(value: unknown): value is ChatCounts {
  return isRecord(value) && COUNTED_STATES.every((state) => typeof value[state] === "number");
}

function isEntry(value: unknown): value is readonly [string, unknown] {
  return Array.isArray(value) && typeof value[0] === "string";
}

function isCountEntry(value: unknown): value is CountEntry {
  if (!isEntry(value) || !isRecord(value[1])) return false;
  return typeof value[1].countedAt === "number" && isCounts(value[1].counts);
}

function isUntimedEntry(value: unknown): value is UntimedEntry {
  return isEntry(value) && isCounts(value[1]);
}

function isTimed(stored: StoredCounts): stored is readonly CountEntry[] {
  return Array.isArray(stored);
}

export function isStoredCounts(value: unknown): value is StoredCounts {
  if (Array.isArray(value)) return value.every(isCountEntry);
  return isRecord(value) && Array.isArray(value.entries) && value.entries.every(isUntimedEntry);
}

export function countsFrom(stored: StoredCounts): CountsByScope {
  if (isTimed(stored)) return new Map(stored);
  return new Map(stored.entries.map(([scope, counts]) => [scope, { counts, countedAt: UNKNOWN_TIME }]));
}

export function withCounted(
  known: CountsByScope,
  counted: ReadonlyMap<string, ChatCounts>,
  countedAt: number,
): CountsByScope {
  const latest = [...counted].map(([scope, counts]): CountEntry => {
    const before = known.get(scope)?.counts;
    const isUnchanged = JSON.stringify(before) === JSON.stringify(counts);
    return [scope, { counts: before && isUnchanged ? before : counts, countedAt }];
  });
  const others = [...known].filter(([scope]) => !counted.has(scope));
  return new Map([...latest, ...others].slice(0, MAX_SAVED_SCOPES));
}
