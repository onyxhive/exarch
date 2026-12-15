import { use, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Workspace } from "@desktop/types";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import { AwakeContext } from "./AwakeContext";
import { BoardShelf } from "./boardShelf";
import type { HiveClient } from "./client";
import { cacheKeyOf, errorMessage, useHiveEvent, useHiveStatus, type HiveConnection } from "./connections";
import { forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";

type ConnectionParts = Pick<HiveConnection, "client" | "connectionId">;

const listsByCacheKey = new Map<string, Workspace[] | null>();
const confirmedCacheKeys = new Set<string>();
const listeners = new Set<() => void>();

forgetMemoryWithHive((isForgotten) => {
  [...listsByCacheKey.keys()].filter(isForgotten).forEach((key) => listsByCacheKey.delete(key));
  [...confirmedCacheKeys].filter(isForgotten).forEach((key) => confirmedCacheKeys.delete(key));
});

function isWorkspaceList(value: unknown): value is Workspace[] {
  return Array.isArray(value) && value.every((workspace) => Array.isArray(workspace?.projects));
}

function workspacesKey(cacheKey: string): string {
  return `${cacheKey}:workspaces`;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function knownWorkspaces(cacheKey: string): Workspace[] | null {
  const known = listsByCacheKey.get(cacheKey);
  if (known !== undefined) return known;
  const saved = readCached(workspacesKey(cacheKey), isWorkspaceList);
  listsByCacheKey.set(cacheKey, saved);
  return saved;
}

function forgetRemovedBoards(connection: ConnectionParts, listed: readonly Workspace[]): void {
  const shelf = new BoardShelf(connection);
  const listedIds = new Set(listed.map(({ id }) => id));
  knownWorkspaces(cacheKeyOf(connection.client))
    ?.filter(({ id }) => !listedIds.has(id))
    .forEach(({ id }) => shelf.forget({ workspaceId: id, projectId: null }));
}

export async function loadWorkspaces(connection: ConnectionParts): Promise<Workspace[]> {
  const cacheKey = cacheKeyOf(connection.client);
  const listed = await connection.client.call<Workspace[]>("list_workspaces");
  const serialized = JSON.stringify(listed);
  const known = knownWorkspaces(cacheKey);
  const isUnchanged = confirmedCacheKeys.has(cacheKey) && serialized === JSON.stringify(known);
  if (known && isUnchanged) return known;
  confirmedCacheKeys.add(cacheKey);
  forgetRemovedBoards(connection, listed);
  listsByCacheKey.set(cacheKey, listed);
  writeCached(workspacesKey(cacheKey), serialized);
  listeners.forEach((listener) => listener());
  return listed;
}

export function useWorkspaces(connectionId: string, client: HiveClient) {
  const status = useHiveStatus(client);
  const isAwake = use(AwakeContext);
  const cacheKey = cacheKeyOf(client);
  const workspaces = useSyncExternalStore(
    subscribe,
    useCallback(() => knownWorkspaces(cacheKey), [cacheKey]),
  );
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useHiveEvent(client, WORKSPACES_UPDATED, () => setRevision((current) => current + 1));

  useEffect(() => {
    if (status !== "online" || !isAwake) return;
    let isCurrent = true;
    loadWorkspaces({ client, connectionId }).then(
      () => isCurrent && setError(null),
      (failure) => isCurrent && setError(errorMessage(failure)),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, connectionId, isAwake, status, revision]);

  return { workspaces, error };
}
