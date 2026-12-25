import { createContext, use, useSyncExternalStore } from "react";

const MOST_LIVE = 2;

export function nextLive(live: readonly string[], visible: readonly string[]): readonly string[] {
  const kept = live.filter((id) => visible.includes(id));
  const next = [...kept, ...visible.filter((id) => !kept.includes(id))].slice(0, MOST_LIVE);
  const isSame = next.length === live.length && next.every((id, index) => id === live[index]);
  return isSame ? live : next;
}

export class LivePreviews {
  private live: readonly string[] = [];
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly isLive = (id: string): boolean => this.live.includes(id);

  readonly showing = (visible: readonly string[]): void => {
    const next = nextLive(this.live, visible);
    if (next === this.live) return;
    this.live = next;
    this.listeners.forEach((listener) => listener());
  };
}

export const LivePreviewsContext = createContext(new LivePreviews());

export function useIsLivePreview(id: string): boolean {
  const { subscribe, isLive } = use(LivePreviewsContext);
  return useSyncExternalStore(subscribe, () => isLive(id));
}
