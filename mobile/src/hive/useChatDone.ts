import { useCallback, useSyncExternalStore } from "react";
import type { Chat, TaskStatus } from "@desktop/types";
import type { UndoNotice } from "@/ui/UndoBar";
import { changeChatState } from "./chatStateChange";
import type { HiveClient } from "./client";
import { errorMessage } from "./connections";

const listeners = new Set<() => void>();
let notice: UndoNotice | null = null;
let noticeCount = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function showNotice(next: UndoNotice | null): void {
  notice = next;
  listeners.forEach((listener) => listener());
}

function announce(text: string, undo?: () => void): void {
  noticeCount += 1;
  showNotice({ id: noticeCount, text, undo });
}

function announceFailure(failure: unknown): void {
  announce(`Not saved: ${errorMessage(failure)}`);
}

export function hideUndoNotice(): void {
  showNotice(null);
}

export function useUndoNotice(): UndoNotice | null {
  return useSyncExternalStore(subscribe, () => notice);
}

export function useChatDone(client: HiveClient) {
  const change = useCallback(
    (chat: Chat, state: TaskStatus, text: string) => {
      const { saved, undo } = changeChatState(client, chat, state);
      announce(text, () => void undo().catch(announceFailure));
      saved.catch(announceFailure);
    },
    [client],
  );

  const markDone = useCallback((chat: Chat) => change(chat, "done", "Marked done"), [change]);
  const reopen = useCallback((chat: Chat) => change(chat, "review", "Reopened"), [change]);

  return { markDone, reopen };
}
