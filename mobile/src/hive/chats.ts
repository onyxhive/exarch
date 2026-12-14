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
import {
  FULL_HISTORY_COMMAND,
  HISTORY_PAGE_COMMAND,
  lacksHistoryPages,
  OlderPages,
  wholeHistory,
  withOlderItems,
  type HistoryPage,
} from "./historyPages";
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

async function newestHistoryPage(client: HiveClient, chatId: string): Promise<HistoryPage> {
  try {
    return await client.call<HistoryPage>(HISTORY_PAGE_COMMAND, { chatId });
  } catch (failure) {
    if (!lacksHistoryPages(failure)) throw failure;
    return wholeHistory(await client.call<LineEvent[]>(FULL_HISTORY_COMMAND, { chatId }));
  }
}

export function useChatFeed(client: HiveClient, chatId: string) {
  const status = useHiveStatus(client);
  const [feed, setFeed] = useState<ChatFeed>(EMPTY_FEED);
  const [error, setError] = useState<string | null>(null);
  const [liveDuringLoad] = useState(() => new LoadBuffer<LineEvent>());
  const [loadedHistory] = useState(() => new LoadedHistory());
  const [olderPages] = useState(() => new OlderPages());
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    liveDuringLoad.begin();
    olderPages.reset(null);
    setIsLoadingOlder(false);
    const settleLoad = (base: (current: ChatFeed) => ChatFeed) => {
      const live = liveDuringLoad.heldItems().filter((event) => !loadedHistory.contains(event));
      liveDuringLoad.end();
      setFeed((current) => live.reduce(reduceLiveFeed, base(current)));
    };
    newestHistoryPage(client, chatId).then(
      (page) => {
        if (!isCurrent) return;
        loadedHistory.record(page.events);
        olderPages.reset(page.beforeCursor);
        settleLoad(() => feedFromHistory(page.events));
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
  }, [client, chatId, status, liveDuringLoad, loadedHistory, olderPages]);

  function loadOlder() {
    const request = olderPages.nextRequest();
    if (!request) return;
    olderPages.start(request);
    setIsLoadingOlder(true);
    client.call<HistoryPage>(HISTORY_PAGE_COMMAND, { chatId, before: request.before }).then(
      (page) => {
        if (!olderPages.isCurrent(request)) return;
        olderPages.settle(request, page.beforeCursor);
        setFeed((current) => withOlderItems(current, feedFromHistory(page.events).items));
        setIsLoadingOlder(false);
      },
      (failure) => {
        if (!olderPages.isCurrent(request)) return;
        olderPages.settle(request, request.before);
        setError(errorMessage(failure));
        setIsLoadingOlder(false);
      },
    );
  }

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

  return { feed, error, dismissError: () => setError(null), send, stop, decide, answer, loadOlder, isLoadingOlder };
}
