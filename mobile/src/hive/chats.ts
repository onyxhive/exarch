import { useEffect, useState } from "react";
import {
  CHAT_EVENT,
  CHAT_OPTION_REJECTED,
  CHAT_UPDATED,
  type ChatEventPayload,
  type OptionRejectedPayload,
} from "@desktop/agentEvents";
import {
  EMPTY_FEED,
  feedFromHistory,
  reduceFeed,
  reduceLiveFeed,
  withAnswers,
  withDecision,
  withSentMessage,
  withStop,
  type ChatFeed,
} from "@desktop/feed";
import type { Chat, PermissionDecision, RuleScope } from "@desktop/types";
import type { HiveClient } from "./client";
import { errorMessage, useHiveEvent, useHiveQuery, useHiveStatus } from "./connections";
import { LoadBuffer, LoadedHistory, type LineEvent } from "./loadBuffer";

function upsert(chats: Chat[] | null, updated: Chat): Chat[] {
  const current = chats ?? [];
  return current.some((chat) => chat.id === updated.id)
    ? current.map((chat) => (chat.id === updated.id ? updated : chat))
    : [updated, ...current];
}

export function useChats(client: HiveClient) {
  const { data, error, setData } = useHiveQuery<Chat[]>(client, "list_chats");
  const upsertChat = (chat: Chat) => setData((current) => upsert(current, chat));
  useHiveEvent<Chat>(client, CHAT_UPDATED, upsertChat);
  return { chats: data ?? [], isLoaded: data !== null, error, upsertChat };
}

export function useChatFeed(client: HiveClient, chatId: string) {
  const status = useHiveStatus(client);
  const [feed, setFeed] = useState<ChatFeed>(EMPTY_FEED);
  const [error, setError] = useState<string | null>(null);
  const [liveDuringLoad] = useState(() => new LoadBuffer<LineEvent>());
  const [loadedHistory] = useState(() => new LoadedHistory());

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    liveDuringLoad.begin();
    const settleLoad = (base: (current: ChatFeed) => ChatFeed) => {
      const live = liveDuringLoad.heldItems().filter((event) => !loadedHistory.contains(event));
      liveDuringLoad.end();
      setFeed((current) => live.reduce(reduceLiveFeed, base(current)));
    };
    client.call<LineEvent[]>("load_chat_history", { chatId }).then(
      (events) => {
        if (!isCurrent) return;
        loadedHistory.record(events);
        settleLoad(() => feedFromHistory(events));
      },
      (failure) => {
        if (!isCurrent) return;
        settleLoad((current) => current);
        setError(errorMessage(failure));
      },
    );
    return () => {
      isCurrent = false;
      liveDuringLoad.end();
    };
  }, [client, chatId, status, liveDuringLoad, loadedHistory]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, (payload) => {
    if (payload.chatId !== chatId) return;
    if (liveDuringLoad.isHolding()) return liveDuringLoad.hold(payload.event);
    if (loadedHistory.contains(payload.event)) return;
    setFeed((current) => reduceLiveFeed(current, payload.event));
  });
  useHiveEvent<OptionRejectedPayload>(client, CHAT_OPTION_REJECTED, (payload) => {
    if (payload.chatId === chatId) setError(payload.message);
  });

  async function perform(cmd: string, args: Record<string, unknown>, update: (feed: ChatFeed) => ChatFeed) {
    try {
      await client.call(cmd, { chatId, ...args });
      setFeed(update);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function send(text: string) {
    setFeed((current) => withSentMessage(current, text, []));
    try {
      await client.call("send_message", { chatId, text, attachments: [] });
    } catch (failure) {
      const message = errorMessage(failure);
      setFeed((current) => reduceFeed(current, { kind: "processExited", message }));
      setError(message);
    }
  }

  const stop = () => perform("interrupt_chat", {}, withStop);

  const decide = (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) =>
    perform("answer_permission", { requestId, decision, suggestion }, (current) =>
      withDecision(current, requestId, decision),
    );

  const answer = (requestId: string, answers: Record<string, string>) =>
    perform("answer_question", { requestId, answers }, (current) => withAnswers(current, requestId, answers));

  return { feed, error, dismissError: () => setError(null), send, stop, decide, answer };
}
