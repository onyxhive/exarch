import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { forgetHiveCache } from "./deviceCache";

export interface SavedHive {
  id: string;
  name: string;
  address: string;
  token: string;
}

const STORAGE_KEY = "hives";
const listeners = new Set<() => void>();

function isSavedHive(value: unknown): value is SavedHive {
  if (typeof value !== "object" || value === null) return false;
  const { id, name, address, token } = value as Record<string, unknown>;
  return [id, name, address, token].every((field) => typeof field === "string");
}

function readHives(): SavedHive[] {
  const stored = SecureStore.getItem(STORAGE_KEY);
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter(isSavedHive) : [];
  } catch {
    return [];
  }
}

let hives: SavedHive[] = readHives();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function replaceHives(next: SavedHive[]): Promise<void> {
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(next));
  hives = next;
  listeners.forEach((listener) => listener());
}

export function savedHives(): SavedHive[] {
  return hives;
}

export function useSavedHives(): SavedHive[] {
  return useSyncExternalStore(subscribe, () => hives);
}

export function newHiveId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function saveHive(hive: SavedHive): Promise<void> {
  const existing = hives.find((saved) => saved.id === hive.id);
  if (existing && existing.address !== hive.address) await forgetHiveCache(hive.id);
  await replaceHives(existing ? hives.map((saved) => (saved.id === hive.id ? hive : saved)) : [...hives, hive]);
}

export async function removeHive(hiveId: string): Promise<void> {
  await replaceHives(hives.filter((saved) => saved.id !== hiveId));
  await forgetHiveCache(hiveId);
}
