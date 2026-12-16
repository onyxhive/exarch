import { useEffect } from "react";
import { CHAT_UPDATED } from "@desktop/agentEvents";
import type { Chat } from "@desktop/types";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveEvent } from "./connections";
import { markChatOpened, markChatShown } from "./noticeShelf";

export function useChatSeen(client: HiveClient, chatId: string, chat: Chat | null): void {
  const cacheKey = cacheKeyOf(client);

  useEffect(() => markChatOpened(cacheKey, chatId), [cacheKey, chatId]);

  useEffect(() => {
    if (chat) markChatShown(cacheKey, chat);
  }, [cacheKey, chat]);

  useHiveEvent<Chat>(client, CHAT_UPDATED, (updated) => {
    if (updated.id === chatId) markChatShown(cacheKey, updated);
  });
}
