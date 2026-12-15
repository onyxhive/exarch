import { useEffect, useState } from "react";
import { CHAT_EVENT, type ChatEventPayload } from "@desktop/agentEvents";
import { feedFromHistory } from "@desktop/feed";
import type { Chat } from "@desktop/types";
import { newestHistoryPage } from "./chats";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveEvent, useHiveStatus } from "./connections";
import { isBlocked } from "./homeSections";
import { changesRequests, pendingRequestIn, type PendingRequest } from "./pendingRequests";

interface KnownRequest {
  readonly key: string;
  readonly request: PendingRequest | null;
}

const requestsByChat = new Map<string, PendingRequest | null>();

export function usePendingRequest(client: HiveClient, chat: Chat): PendingRequest | null {
  const status = useHiveStatus(client);
  const chatId = chat.id;
  const key = `${cacheKeyOf(client)}:${chatId}`;
  const needsRequest = isBlocked(chat);
  const [known, setKnown] = useState<KnownRequest | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => (needsRequest ? client.watchChat(chatId) : undefined), [client, chatId, needsRequest]);

  useEffect(() => {
    if (!needsRequest) requestsByChat.delete(key);
    if (!needsRequest || status !== "online") return;
    let isCurrent = true;
    newestHistoryPage(client, chatId).then(
      (page) => {
        if (!isCurrent) return;
        const request = pendingRequestIn(feedFromHistory(page.events).items);
        requestsByChat.set(key, request);
        setKnown({ key, request });
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, key, needsRequest, chat.updatedAt, status, revision]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, (payload) => {
    if (payload.chatId === chatId && changesRequests(payload.event.kind)) setRevision((current) => current + 1);
  });

  if (!needsRequest) return null;
  return known?.key === key ? known.request : (requestsByChat.get(key) ?? null);
}
