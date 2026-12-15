import { useCallback, useEffect, useState } from "react";
import type { HiveClient } from "./client";
import { cacheKeyOf } from "./connections";
import { forgetCached, readCached, writeCached } from "./deviceCache";
import { DraftShelf } from "./draftShelf";

const SAVE_DELAY_MS = 400;

function isText(value: unknown): value is string {
  return typeof value === "string";
}

const shelf = new DraftShelf({
  read: (key) => readCached(key, isText),
  write: (key, text) => writeCached(key, JSON.stringify(text)),
  forget: forgetCached,
});

export function newChatDraftId(workspaceId: string): string {
  return `new:${workspaceId}`;
}

export function useChatDraft(client: HiveClient, draftId: string) {
  const key = `${cacheKeyOf(client)}:draft:${draftId}`;
  const [draft, setDraft] = useState(() => ({ key, text: shelf.draftFor(key) }));
  const text = draft.key === key ? draft.text : shelf.draftFor(key);

  useEffect(() => {
    const saving = setTimeout(() => shelf.save(key), SAVE_DELAY_MS);
    return () => clearTimeout(saving);
  }, [key, text]);

  useEffect(() => () => shelf.save(key), [key]);

  const setText = useCallback(
    (next: string) => {
      shelf.keep(key, next);
      setDraft({ key, text: next });
    },
    [key],
  );

  return { text, setText };
}
