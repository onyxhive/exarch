import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { HiveClient, type HiveStatus } from "./client";
import { forgetHiveCache, hiveCacheKey } from "./deviceCache";
import { isKeptConnected } from "./keepConnected";
import { removeHive, useSavedHives, type SavedHive } from "./savedHives";

interface Connection {
  key: string;
  client: HiveClient;
  connectionId: string;
}

export interface HiveConnection {
  hive: SavedHive;
  client: HiveClient;
  connectionId: string;
}

const connections = new Map<string, Connection>();
const cacheKeysByClient = new WeakMap<HiveClient, string>();
let openedConnectionCount = 0;

function enterForeground(client: HiveClient): void {
  client.enterForeground();
  client.resume();
}

function enterBackground(client: HiveClient): void {
  if (isKeptConnected()) client.enterBackground();
  else client.suspend();
}

AppState.addEventListener("change", (state) => {
  if (state === "active") connections.forEach(({ client }) => enterForeground(client));
  if (state === "background") connections.forEach(({ client }) => enterBackground(client));
});

function connectionKey(hive: SavedHive): string {
  return `${hive.address}\n${hive.token}`;
}

function connectionFor(hive: SavedHive): Connection {
  const key = connectionKey(hive);
  const existing = connections.get(hive.id);
  if (existing?.key === key) return existing;
  existing?.client.stop();
  openedConnectionCount += 1;
  const client = new HiveClient({ address: hive.address, token: hive.token });
  const connection = { key, client, connectionId: `${hive.id}#${openedConnectionCount}` };
  cacheKeysByClient.set(client, hiveCacheKey(hive));
  connections.set(hive.id, connection);
  client.start();
  return connection;
}

export function clientFor(hive: SavedHive): HiveClient {
  return connectionFor(hive).client;
}

export function openConnection(hive: SavedHive): HiveConnection {
  const { client, connectionId } = connectionFor(hive);
  return { hive, client, connectionId };
}

export function cacheKeyOf(client: HiveClient): string {
  const cacheKey = cacheKeysByClient.get(client);
  if (cacheKey === undefined) throw new Error("This hive connection was not opened from a saved hive");
  return cacheKey;
}

export async function removeMachine(hiveId: string): Promise<void> {
  await removeHive(hiveId);
  connections.get(hiveId)?.client.stop();
  connections.delete(hiveId);
  await forgetHiveCache(hiveId);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useHive(hiveId: string): HiveConnection | null {
  const hive = useSavedHives().find((saved) => saved.id === hiveId);
  return hive ? openConnection(hive) : null;
}

export function useHiveStatus(client: HiveClient): HiveStatus {
  return useSyncExternalStore(client.onStatusChange, client.currentStatus);
}

export function useHiveEvent<T>(client: HiveClient, name: string, listener: (payload: T) => void): void {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => client.on(name, (payload) => latest.current(payload as T)), [client, name]);
}

export interface HiveQuery<T> {
  data: T | null;
  error: string | null;
  setData: (update: (current: T | null) => T | null) => void;
}

export function useHiveQuery<T>(client: HiveClient, cmd: string, args: Record<string, unknown> = {}): HiveQuery<T> {
  const status = useHiveStatus(client);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const argsKey = JSON.stringify(args);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    client.call<T>(cmd, JSON.parse(argsKey)).then(
      (result) => {
        if (!isCurrent) return;
        setData(result);
        setError(null);
      },
      (failure) => isCurrent && setError(errorMessage(failure)),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, cmd, argsKey, status]);

  return { data, error, setData };
}

export function useHiveAction() {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (work: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setIsBusy(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { isBusy, error, run, clearError };
}
