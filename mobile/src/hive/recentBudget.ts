export interface RecentLimits {
  readonly maxEntries: number;
  readonly maxBytes: number;
}

export interface Sized {
  readonly bytes: number;
}

export interface RecentEntries<T> {
  readonly kept: T[];
  readonly evicted: T[];
}

export function withRecentlyUsed<T extends Sized>(
  recent: readonly T[],
  used: T,
  keyOf: (entry: T) => string,
  limits: RecentLimits,
): RecentEntries<T> {
  const usedKey = keyOf(used);
  const ordered = [used, ...recent.filter((entry) => keyOf(entry) !== usedKey)];
  const kept: T[] = [];
  let bytes = 0;
  for (const entry of ordered) {
    const fits = kept.length === 0 || (kept.length < limits.maxEntries && bytes + entry.bytes <= limits.maxBytes);
    if (!fits) break;
    kept.push(entry);
    bytes += entry.bytes;
  }
  return { kept, evicted: ordered.slice(kept.length) };
}
