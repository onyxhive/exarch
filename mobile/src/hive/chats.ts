import { useCallback, useEffect, useRef, useState } from "react";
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
  withSentMessage,
  type ChatFeed,
} from "@desktop/feed";
import type { Chat, ImageAttachment, PermissionDecision, RuleScope } from "@desktop/types";
import type { HiveClient } from "./client";
import { cacheKeyOf, errorMessage, useHiveEvent, useHiveQuery, useHiveStatus } from "./connections";
import { readCached, writeCached } from "./deviceCache";
import {
  FULL_HISTORY_COMMAND,
  HISTORY_PAGE_COMMAND,
  lacksCommand,
  OlderPages,
  wholeHistory,
  withOlderItems,
  type HistoryPage,
} from "./historyPages";
import { LiveBatch, TIMEOUT_FLUSH_TIMER } from "./liveBatch";
import { LoadBuffer, LoadedHistory, type LineEvent } from "./loadBuffer";
import { persistLater } from "./persistLater";
import { saveTranscript, savedTranscript } from "./savedTranscripts";
import { fetchChat, isChat } from "./singleChat";
import { withLiveEvents, withNewestPage, type CachedTranscript } from "./transcriptCache";

const LIVE_FLUSH_MS = 40;
const CHAT_LIST_SAVE_DELAY_MS = 5000;
const TRANSCRIPT_SAVE_DELAY_MS = 3000;

function isChatList(value: unknown): value is Chat[] {
  return Array.isArray(value);
}

function chatListKey(cacheKey: string): string {
  return `${cacheKey}:chats`;
}

function chatKey(cacheKey: string, chatId: string): string {
  return `${cacheKey}:chat:${chatId}`;
}

function olderPagesBefore(transcript: CachedTranscript | null): OlderPages {
  const pages = new OlderPages();
  pages.reset(transcript?.beforeCursor ?? null);
  return pages;
}

function upsert(chats: Chat[] | null, updated: Chat): Chat[] {
  const current = chats ?? [];
  return current.some((chat) => chat.id === updated.id)
    ? current.map((chat) => (chat.id === updated.id ? updated : chat))
    : [updated, ...current];
}

export function useChats(client: HiveClient) {
  const [cacheKey] = useState(() => cacheKeyOf(client));
  const [saved] = useState(() => readCached(chatListKey(cacheKey), isChatList));
  const { data, error, setData } = useHiveQuery<Chat[]>(client, "list_chats");
  const [saver] = useState(() =>
    persistLater<Chat[]>({
      write: (chats) => writeCached(chatListKey(cacheKey), JSON.stringify(chats)),
      delayMs: CHAT_LIST_SAVE_DELAY_MS,
      timer: TIMEOUT_FLUSH_TIMER,
    }),
  );
  useEffect(() => {
    if (data) saver.push(data);
  }, [data, saver]);
  useEffect(() => () => saver.flush(), [saver]);
  const upsertChat = (chat: Chat) => setData((current) => upsert(current ?? saved, chat));
  useHiveEvent<Chat>(client, CHAT_UPDATED, upsertChat);
  return { chats: data ?? saved ?? [], isLoaded: data !== null, error, upsertChat };
}

export function useChat(client: HiveClient, chatId: string) {
  const status = useHiveStatus(client);
  const [cacheKey] = useState(() => cacheKeyOf(client));
  const [chat, setChat] = useState(() => readCached(chatKey(cacheKey, chatId), isChat));

  const updateChat = useCallback(
    (latest: Chat) => {
      setChat(latest);
      writeCached(chatKey(cacheKey, chatId), JSON.stringify(latest));
    },
    [cacheKey, chatId],
  );

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    fetchChat(client, chatId).then(
      (fetched) => isCurrent && updateChat(fetched),
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, status, updateChat]);

  useHiveEvent<Chat>(client, CHAT_UPDATED, (updated) => {
    if (updated.id === chatId) updateChat(updated);
  });

  return { chat, updateChat };
}

export async function newestHistoryPage(client: HiveClient, chatId: string): Promise<HistoryPage> {
  try {
    return await client.call<HistoryPage>(HISTORY_PAGE_COMMAND, { chatId });
  } catch (failure) {
    if (!lacksCommand(failure)) throw failure;
    return wholeHistory(await client.call<LineEvent[]>(FULL_HISTORY_COMMAND, { chatId }));
  }
}

export function useChatFeed(client: HiveClient, chatId: string) {
  "use no memo";
  const status = useHiveStatus(client);
  const [cacheKey] = useState(() => cacheKeyOf(client));
  const [saved] = useState(() => savedTranscript(cacheKey, chatId));
  const transcript = useRef(saved);
  const [isShowingSaved, setIsShowingSaved] = useState(saved !== null);
  const [feed, setFeed] = useState<ChatFeed>(() => (saved ? feedFromHistory(saved.events) : EMPTY_FEED));
  const [error, setError] = useState<string | null>(null);
  const [liveDuringLoad] = useState(() => new LoadBuffer<LineEvent>());
  const [loadedHistory] = useState(() => new LoadedHistory());
  const [olderPages] = useState(() => olderPagesBefore(saved));
  const [saver] = useState(() =>
    persistLater<CachedTranscript>({
      write: (latest) => saveTranscript(cacheKey, chatId, latest),
      delayMs: TRANSCRIPT_SAVE_DELAY_MS,
      timer: TIMEOUT_FLUSH_TIMER,
    }),
  );
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isLoadingLatest, setIsLoadingLatest] = useState(true);
  const [liveBatch] = useState(
    () =>
      new LiveBatch<LineEvent>({
        apply: (events) => setFeed((current) => events.reduce(reduceLiveFeed, current)),
        canWait: (event) => event.kind === "textDelta",
        delayMs: LIVE_FLUSH_MS,
        timer: TIMEOUT_FLUSH_TIMER,
      }),
  );

  const rememberLive = useCallback(
    (events: readonly LineEvent[]) => {
      if (!transcript.current) return;
      transcript.current = withLiveEvents(transcript.current, events);
      saver.push(transcript.current);
      if (events.some((event) => event.kind === "turnEnded")) saver.flush();
    },
    [saver],
  );

  useEffect(() => () => saver.flush(), [saver]);

  useEffect(() => client.watchChat(chatId), [client, chatId]);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    liveBatch.discard();
    liveDuringLoad.begin();
    olderPages.reset(null);
    setIsLoadingOlder(false);
    setIsLoadingLatest(true);
    const settleLoad = (base: (current: ChatFeed) => ChatFeed) => {
      const live = liveDuringLoad.heldItems().filter((event) => !loadedHistory.contains(event));
      liveDuringLoad.end();
      setFeed((current) => live.reduce(reduceLiveFeed, base(current)));
      setIsLoadingLatest(false);
      rememberLive(live);
    };
    newestHistoryPage(client, chatId).then(
      (page) => {
        if (!isCurrent) return;
        const merged = withNewestPage(transcript.current, page);
        transcript.current = merged;
        saver.push(merged);
        loadedHistory.record(merged.events);
        olderPages.reset(merged.beforeCursor);
        settleLoad(() => feedFromHistory(merged.events));
        saver.flush();
        setIsShowingSaved(false);
      },
      (failure) => {
        if (!isCurrent) return;
        settleLoad((current) => current);
        setError(errorMessage(failure));
      },
    );
    return () => {
      isCurrent = false;
      liveBatch.discard();
      liveDuringLoad.end();
    };
  }, [client, chatId, status, liveDuringLoad, loadedHistory, olderPages, liveBatch, saver, rememberLive]);

  function loadOlder() {
    if (status !== "online") return;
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
    liveBatch.push(payload.event);
    rememberLive([payload.event]);
  });
  useHiveEvent<OptionRejectedPayload>(client, CHAT_OPTION_REJECTED, (payload) => {
    if (payload.chatId === chatId) setError(payload.message);
  });

  const perform = useCallback(
    async (cmd: string, args: Record<string, unknown>) => {
      try {
        await client.call(cmd, { chatId, ...args });
      } catch (failure) {
        setError(errorMessage(failure));
      }
    },
    [client, chatId],
  );

  async function send(text: string, attachments: ImageAttachment[]) {
    try {
      await client.call("send_message", { chatId, text, attachments });
    } catch (failure) {
      const message = errorMessage(failure);
      const unsent = (current: ChatFeed) => withSentMessage(current, text, attachments);
      setFeed((current) => reduceFeed(unsent(current), { kind: "processExited", message }));
      setError(message);
    }
  }

  const stop = () => perform("interrupt_chat", {});

  const decide = useCallback(
    (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) =>
      perform("answer_permission", { requestId, decision, suggestion }),
    [perform],
  );

  const answer = useCallback(
    (requestId: string, answers: Record<string, string>) => perform("answer_question", { requestId, answers }),
    [perform],
  );

  return {
    feed,
    error,
    isShowingSaved,
    dismissError: () => setError(null),
    send,
    stop,
    decide,
    answer,
    loadOlder,
    isLoadingOlder,
    isLoadingLatest,
    hasOlder: olderPages.hasOlder(),
  };
}
