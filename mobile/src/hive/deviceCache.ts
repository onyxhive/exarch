import { SQLiteStorage } from "expo-sqlite/kv-store";
import type { SavedHive } from "./savedHives";

const CACHE_VERSION = "v1";
const storage = new SQLiteStorage("hive-cache.db");
const memories = new Set<(isForgotten: (key: string) => boolean) => void>();

function hivePrefix(hiveId: string): string {
  return `${CACHE_VERSION}:${hiveId}@`;
}

function warnCacheFailure(failure: unknown): void {
  console.warn("The phone cache could not be updated", failure);
}

export function hiveCacheKey(hive: SavedHive): string {
  return `${hivePrefix(hive.id)}${hive.address.trim()}`;
}

export function readCached<T>(key: string, isValid: (value: unknown) => value is T): T | null {
  const stored = storage.getItemSync(key);
  if (stored === null) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCached(key: string, serialized: string): void {
  storage.setItemAsync(key, serialized).catch(warnCacheFailure);
}

export function forgetCached(key: string): void {
  storage.removeItemAsync(key).catch(warnCacheFailure);
}

export function forgetMemoryWithHive(forget: (isForgotten: (key: string) => boolean) => void): void {
  memories.add(forget);
}

export async function forgetHiveCache(hiveId: string): Promise<void> {
  memories.forEach((forget) => forget((key) => key.startsWith(hivePrefix(hiveId))));
  const keys = await storage.getAllKeysAsync();
  await Promise.all(keys.filter((key) => key.startsWith(hivePrefix(hiveId))).map((key) => storage.removeItemAsync(key)));
}
