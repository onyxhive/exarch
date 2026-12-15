import { useCallback, useEffect, useState } from "react";
import { CHAT_EVENT, type ChatEventPayload } from "@desktop/agentEvents";
import { feedFromHistory } from "@desktop/feed";
import type { Chat } from "@desktop/types";
import { newestHistoryPage } from "./chats";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveEvent, useHiveStatus } from "./connections";
import { isBlocked } from "./homeSections";
import {
  afterEvent,
  afterFailedLoad,
  changesRequests,
  isCurrentReading,
  pendingRequestIn,
  unconfirmed,
  unwatched,
  type PendingRequest,
  type RequestReading,
} from "./pendingRequests";
import { forgetRequestReading, keepRequestReading, requestKey, requestReading } from "./requestShelf";
import { saveNewestPage } from "./savedTranscripts";

interface KnownReading {
  readonly key: string;
  readonly reading: RequestReading;
}

export interface ShownRequest {
  readonly request: PendingRequest | null;
  readonly isCurrent: boolean;
}

const NOTHING_ASKED: ShownRequest = { request: null, isCurrent: false };

export function usePendingRequest(client: HiveClient, chat: Chat): ShownRequest {
  const status = useHiveStatus(client);
  const { id: chatId, updatedAt: chatUpdatedAt } = chat;
  const key = requestKey(cacheKeyOf(client), chatId);
  const needsRequest = isBlocked(chat);
  const [known, setKnown] = useState<KnownReading | null>(null);
  const [revision, setRevision] = useState(0);

  const changeReading = useCallback(
    (change: (current: RequestReading) => RequestReading) => {
      const reading = change(requestReading(key));
      keepRequestReading(key, reading);
      setKnown({ key, reading });
    },
    [key],
  );

  useEffect(() => {
    if (!needsRequest) return;
    const stopWatching = client.watchChat(chatId);
    return () => {
      stopWatching();
      keepRequestReading(key, unwatched(requestReading(key)));
    };
  }, [client, chatId, key, needsRequest]);

  useEffect(() => {
    if (!needsRequest) {
      forgetRequestReading(key);
      setKnown(null);
      return;
    }
    if (status !== "online") return changeReading(unconfirmed);
    let isCurrent = true;
    newestHistoryPage(client, chatId).then(
      (page) => {
        if (!isCurrent) return;
        const request = pendingRequestIn(feedFromHistory(page.events).items);
        saveNewestPage(cacheKeyOf(client), { chatId, page, chatUpdatedAt });
        changeReading(() => ({ request, chatUpdatedAt, isWatched: true }));
      },
      () => {
        if (!isCurrent || client.currentStatus() !== "online") return;
        changeReading((reading) => afterFailedLoad(reading, chatUpdatedAt));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, key, needsRequest, chatUpdatedAt, status, revision, changeReading]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, ({ chatId: changedId, event }) => {
    if (changedId !== chatId || !changesRequests(event.kind)) return;
    changeReading((reading) => afterEvent(reading, event));
    setRevision((current) => current + 1);
  });

  if (!needsRequest) return NOTHING_ASKED;
  const reading = known?.key === key ? known.reading : requestReading(key);
  return { request: reading.request, isCurrent: isCurrentReading(reading, chatUpdatedAt) };
}
