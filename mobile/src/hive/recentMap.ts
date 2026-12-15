import { withRecentlyUsed, type RecentLimits } from "./recentBudget.ts";

export interface RecentEntry<T> {
  readonly key: string;
  readonly value: T;
  readonly bytes: number;
}

export class RecentMap<T> {
  private entries: readonly RecentEntry<T>[] = [];
  private readonly limits: RecentLimits;

  constructor(limits: RecentLimits) {
    this.limits = limits;
  }

  get(key: string): T | undefined {
    return this.entries.find((entry) => entry.key === key)?.value;
  }

  keep(entry: RecentEntry<T>): void {
    this.entries = withRecentlyUsed(this.entries, entry, ({ key }) => key, this.limits).kept;
  }

  replaceEach(change: (value: T, key: string) => T): void {
    this.entries = this.entries.map((entry) => ({ ...entry, value: change(entry.value, entry.key) }));
  }

  forget(isForgotten: (key: string) => boolean): void {
    this.entries = this.entries.filter(({ key }) => !isForgotten(key));
  }
}
