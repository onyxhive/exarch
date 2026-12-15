import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import { AwakeContext } from "./AwakeContext";
import { scopeArgs, scopeKey, type ChatCounts, type Scope } from "./board";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveEvent, useHiveStatus } from "./connections";
import { forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import { isSavedCounts, NO_COUNTS, type SavedCounts } from "./savedCounts";

const REFRESH_DELAY_MS = 400;
const MAX_SAVED_SCOPES = 100;

type CountsByScope = ReadonlyMap<string, ChatCounts>;

export interface ScopeCounts {
  readonly counts: CountsByScope;
  readonly countedAt: number;
}

const countsByHive = new Map<string, SavedCounts>();

forgetMemoryWithHive((isForgotten) => {
  [...countsByHive.keys()].filter(isForgotten).forEach((key) => countsByHive.delete(key));
});

function countsKey(client: HiveClient): string {
  return `${cacheKeyOf(client)}:counts`;
}

function knownCounts(client: HiveClient): SavedCounts {
  const key = countsKey(client);
  const known = countsByHive.get(key) ?? readCached(key, isSavedCounts) ?? NO_COUNTS;
  countsByHive.set(key, known);
  return known;
}

function saveCounts(client: HiveClient, loaded: CountsByScope): SavedCounts {
  const key = countsKey(client);
  const known = knownCounts(client).entries;
  const others = known.filter(([scope]) => !loaded.has(scope));
  const latest = [...loaded, ...others].slice(0, MAX_SAVED_SCOPES);
  const isUnchanged = JSON.stringify(latest) === JSON.stringify(known);
  const saved = { countedAt: Date.now(), entries: isUnchanged ? known : latest };
  countsByHive.set(key, saved);
  writeCached(key, JSON.stringify(saved));
  return saved;
}

async function countsOf(client: HiveClient, scopes: readonly Scope[]): Promise<CountsByScope> {
  const entries = await Promise.all(
    scopes.map(async (scope) => {
      const counts = await client.call<ChatCounts>("chat_counts", scopeArgs(scope));
      return [scopeKey(scope), counts] as const;
    }),
  );
  return new Map(entries);
}

export function needsYouCount(counts: ChatCounts): number {
  return counts.permission + counts.question + counts.review;
}

export function blockedCount(counts: ChatCounts): number {
  return counts.permission + counts.question;
}

export function useScopeCounts(client: HiveClient, scopes: readonly Scope[]): ScopeCounts {
  const status = useHiveStatus(client);
  const isAwake = use(AwakeContext);
  const [saved, setSaved] = useState(() => knownCounts(client));
  const [revision, setRevision] = useState(0);
  const refreshing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scopesKey = JSON.stringify(scopes);

  useEffect(() => {
    if (status !== "online" || !isAwake) return;
    let isCurrent = true;
    countsOf(client, JSON.parse(scopesKey)).then(
      (loaded) => {
        const latest = saveCounts(client, loaded);
        if (isCurrent) setSaved(latest);
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, scopesKey, isAwake, status, revision]);

  useEffect(
    () => () => {
      if (refreshing.current) clearTimeout(refreshing.current);
    },
    [],
  );

  const refreshSoon = useCallback(() => {
    if (!isAwake || refreshing.current) return;
    refreshing.current = setTimeout(() => {
      refreshing.current = null;
      setRevision((current) => current + 1);
    }, REFRESH_DELAY_MS);
  }, [isAwake]);

  useHiveEvent(client, CHAT_UPDATED, refreshSoon);

  const { entries, countedAt } = saved;
  const counts = useMemo(() => new Map(entries), [entries]);
  return { counts, countedAt };
}
