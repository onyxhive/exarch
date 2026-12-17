import { useCallback, useEffect, useEffectEvent } from "react";
import type { Chat } from "@desktop/types";
import { newestHistoryPage } from "./chats";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveStatus } from "./connections";
import type { HomeRow } from "./homeSections";
import { nextIdleMoment, runWhenIdle } from "./idle";
import { chatsToFetch, likelyChats } from "./likelyChats";
import { prepareChat, savedVersionOf, saveNewestPage } from "./savedTranscripts";

interface ReadyChatsInput {
  client: HiveClient;
  rows: readonly HomeRow[];
  isWatching: boolean;
}

const ROWS_FIRST_MS = 1000;

export function useReadyChats({ client, rows, isWatching }: ReadyChatsInput): (chat: Chat) => void {
  const isOnline = useHiveStatus(client) === "online";
  const cacheKey = cacheKeyOf(client);
  const likely = likelyChats(rows);
  const likelyKey = likely.map(({ id, updatedAt }) => `${id}@${updatedAt}`).join();

  const prepareLikely = useEffectEvent(() => runWhenIdle(likely.map(({ id }) => () => prepareChat(cacheKey, id))));

  const fetchChanged = useEffectEvent(async (isCancelled: () => boolean) => {
    for (const { id: chatId, updatedAt } of chatsToFetch(likely, (id) => savedVersionOf(cacheKey, id))) {
      const page = await newestHistoryPage(client, chatId);
      await nextIdleMoment();
      saveNewestPage(cacheKey, { chatId, page, chatUpdatedAt: updatedAt });
      if (isCancelled()) return;
    }
  });

  useEffect(() => {
    if (!isWatching || !likelyKey) return;
    let isCancelled = false;
    let stopPreparing = () => {};
    const prepare = () => {
      if (!isCancelled) stopPreparing = prepareLikely();
    };
    const waiting = setTimeout(() => {
      prepare();
      if (isOnline) fetchChanged(() => isCancelled).then(prepare, () => undefined);
    }, ROWS_FIRST_MS);
    return () => {
      isCancelled = true;
      clearTimeout(waiting);
      stopPreparing();
    };
  }, [isWatching, isOnline, likelyKey]);

  return useCallback((chat: Chat) => prepareChat(cacheKey, chat.id), [cacheKey]);
}
