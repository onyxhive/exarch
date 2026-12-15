import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import { scopeArgs, scopeKey, type ChatCounts, type Scope } from "./board";
import type { HiveClient } from "./client";
import { useHiveEvent, useHiveStatus } from "./connections";

const REFRESH_DELAY_MS = 400;

type CountsByScope = ReadonlyMap<string, ChatCounts>;

const NO_COUNTS: CountsByScope = new Map();
const lastCounts = new WeakMap<HiveClient, CountsByScope>();

function rememberedCounts(client: HiveClient): CountsByScope {
  return lastCounts.get(client) ?? NO_COUNTS;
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

export function useScopeCounts(client: HiveClient, scopes: readonly Scope[]): CountsByScope {
  const status = useHiveStatus(client);
  const [counts, setCounts] = useState(() => rememberedCounts(client));
  const [revision, setRevision] = useState(0);
  const refreshing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scopesKey = JSON.stringify(scopes);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    countsOf(client, JSON.parse(scopesKey)).then(
      (loaded) => {
        const merged = new Map([...rememberedCounts(client), ...loaded]);
        lastCounts.set(client, merged);
        if (isCurrent) setCounts(merged);
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, scopesKey, status, revision]);

  useEffect(
    () => () => {
      if (refreshing.current) clearTimeout(refreshing.current);
    },
    [],
  );

  const refreshSoon = useCallback(() => {
    if (refreshing.current) return;
    refreshing.current = setTimeout(() => {
      refreshing.current = null;
      setRevision((current) => current + 1);
    }, REFRESH_DELAY_MS);
  }, []);

  useHiveEvent(client, CHAT_UPDATED, refreshSoon);

  return counts;
}
