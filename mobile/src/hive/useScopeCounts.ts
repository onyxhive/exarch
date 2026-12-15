import { use, useCallback, useEffect, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import { AwakeContext } from "./AwakeContext";
import { scopeArgs, scopeKey, type ChatCounts, type Scope } from "./board";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveEvent, useHiveStatus } from "./connections";
import { forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import { countsFrom, isStoredCounts, NO_COUNTS, withCounted, type CountsByScope } from "./savedCounts";

const REFRESH_DELAY_MS = 400;

const countsByHive = new Map<string, CountsByScope>();

forgetMemoryWithHive((isForgotten) => {
  [...countsByHive.keys()].filter(isForgotten).forEach((key) => countsByHive.delete(key));
});

function countsKey(client: HiveClient): string {
  return `${cacheKeyOf(client)}:counts`;
}

function knownCounts(client: HiveClient): CountsByScope {
  const key = countsKey(client);
  const known = countsByHive.get(key);
  if (known) return known;
  const stored = readCached(key, isStoredCounts);
  const saved = stored ? countsFrom(stored) : NO_COUNTS;
  countsByHive.set(key, saved);
  return saved;
}

function saveCounts(client: HiveClient, counted: ReadonlyMap<string, ChatCounts>): CountsByScope {
  const key = countsKey(client);
  const latest = withCounted(knownCounts(client), counted, Date.now());
  countsByHive.set(key, latest);
  writeCached(key, JSON.stringify([...latest]));
  return latest;
}

async function countsOf(client: HiveClient, scopes: readonly Scope[]): Promise<ReadonlyMap<string, ChatCounts>> {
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

export function useScopeCounts(client: HiveClient, scopes: readonly Scope[]): CountsByScope {
  const status = useHiveStatus(client);
  const isAwake = use(AwakeContext);
  const [counts, setCounts] = useState(() => knownCounts(client));
  const [revision, setRevision] = useState(0);
  const refreshing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scopesKey = JSON.stringify(scopes);

  useEffect(() => {
    if (status !== "online" || !isAwake) return;
    let isCurrent = true;
    countsOf(client, JSON.parse(scopesKey)).then(
      (loaded) => {
        const latest = saveCounts(client, loaded);
        if (isCurrent) setCounts(latest);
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

  return counts;
}
