import { useSyncExternalStore } from "react";
import { dayStart } from "@/hive/messageTime";

const MINUTE_MS = 60_000;
const listeners = new Set<() => void>();
let ticking: ReturnType<typeof setInterval> | undefined;

function tellEveryone(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ticking ??= setInterval(tellEveryone, MINUTE_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(ticking);
    ticking = undefined;
  };
}

function today(): number {
  return dayStart(Date.now());
}

export function useToday(): number {
  return useSyncExternalStore(subscribe, today);
}
