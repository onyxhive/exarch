import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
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
  reduceLiveFeed,
  type ChatFeed,
} from "@desktop/feed";
import type { Chat, ImageAttachment } from "@desktop/types";
import type { ChatPage } from "./board";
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
import { LoadBuffer, LoadedHistory, withTime, type LineEvent } from "./loadBuffer";
import { persistLater } from "./persistLater";
import { confirmedRequestId } from "./requestShelf";
import { knownChat, saveChat } from "./savedChats";
import { keptReadyChat, readyChat, saveTranscript } from "./savedTranscripts";
import { fetchChat, isChat } from "./singleChat";
import { withLiveEvents, withNewestPage, type CachedTranscript } from "./transcriptCache";

const LIVE_FLUSH_MS = 40;
const TRANSCRIPT_SAVE_DELAY_MS = 15000;
const RECENT_CHATS = { limit: 30 };
const NO_CHATS: readonly Chat[] = [];

function isChatList(value: unknown): value is Chat[] {
  return Array.isArray(value) && value.every(isChat);
}

function recentChatsKey(cacheKey: string): string {
  return `${cacheKey}:chats`;
}

function olderPagesBefore(transcript: CachedTranscript | null): OlderPages {
  const pages = new OlderPages();
  pages.reset(transcript?.beforeCursor ?? null);
  return pages;
}

export function useRecentChats(client: HiveClient): readonly Chat[] {
  const [cacheKey] = useState(() => cacheKeyOf(client));
  const [saved] = useState(() => readCached(recentChatsKey(cacheKey), isChatList));
  const chats = useHiveQuery<ChatPage>(client, "list_chats_page", RECENT_CHATS).data?.chats;
  useEffect(() => {
    if (chats) writeCached(recentChatsKey(cacheKey), JSON.stringify(chats));
  }, [cacheKey, chats]);
  return chats ?? saved ?? NO_CHATS;
}

export function useChat(client: HiveClient, chatId: string) {
  const status = useHiveStatus(client);
  const [cacheKey] = useState(() => cacheKeyOf(client));
  const [chat, setChat] = useState(() => knownChat(cacheKey, chatId));

  const updateChat = useCallback(
    (latest: Chat) => {
      setChat((current) => (JSON.stringify(current) === JSON.stringify(latest) ? current : latest));
      saveChat(cacheKey, latest);
    },
    [cacheKey],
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
  const [kept] = useState(() => keptReadyChat(cacheKey, chatId));
  const opened = useRef(kept);
  const hasReadSaved = useRef(kept !== null);
  const transcript = useRef(kept?.transcript ?? null);
  const [isShowingSaved, setIsShowingSaved] = useState(kept !== null);
  const [isReadingSaved, setIsReadingSaved] = useState(kept === null);
  const [feed, setFeed] = useState<ChatFeed>(kept?.feed ?? EMPTY_FEED);
  const [error, setError] = useState<string | null>(null);
  const [liveDuringLoad] = useState(() => new LoadBuffer<LineEvent>());
  const [loadedHistory] = useState(() => new LoadedHistory());
  const [olderPages] = useState(() => olderPagesBefore(kept?.transcript ?? null));
  const [saver] = useState(() =>
    persistLater<CachedTranscript>({
      write: (latest) => saveTranscript(cacheKey, { chatId, transcript: latest }),
      delayMs: TRANSCRIPT_SAVE_DELAY_MS,
      timer: TIMEOUT_FLUSH_TIMER,
    }),
  );
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isLoadingLatest, setIsLoadingLatest] = useState(true);
  const [confirmedAskId, setConfirmedAskId] = useState(() => confirmedRequestId(cacheKey, chatId));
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
      const latest = withLiveEvents(transcript.current, events);
      if (latest === transcript.current) return;
      transcript.current = latest;
      saver.push(latest);
      if (events.some((event) => event.kind === "turnEnded")) saver.flush();
    },
    [saver],
  );

  const readSaved = useCallback(() => {
    if (hasReadSaved.current) return;
    hasReadSaved.current = true;
    setIsReadingSaved(false);
    const saved = readyChat(cacheKey, chatId);
    if (!saved) return;
    opened.current = saved;
    transcript.current = saved.transcript;
    olderPages.reset(saved.transcript.beforeCursor);
    if (liveDuringLoad.isHolding()) olderPages.pause();
    setFeed(saved.feed);
    setIsShowingSaved(true);
  }, [cacheKey, chatId, olderPages, liveDuringLoad]);

  useEffect(() => {
    if (hasReadSaved.current) return;
    const frame = requestAnimationFrame(readSaved);
    return () => cancelAnimationFrame(frame);
  }, [readSaved]);

  useEffect(() => () => saver.flush(), [saver]);

  useEffect(() => {
    const leaving = AppState.addEventListener("change", (state) => state !== "active" && saver.flush());
    return () => leaving.remove();
  }, [saver]);

  useEffect(() => client.watchChat(chatId), [client, chatId]);

  useEffect(() => {
    if (status !== "online") {
      setIsLoadingLatest(true);
      setConfirmedAskId(null);
      return;
    }
    let isCurrent = true;
    liveBatch.discard();
    liveDuringLoad.begin();
    olderPages.pause();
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
        readSaved();
        const merged = withNewestPage(transcript.current, page);
        transcript.current = merged;
        saver.push(merged);
        loadedHistory.record(merged.events);
        olderPages.reset(merged.beforeCursor);
        const saved = opened.current;
        settleLoad((current) =>
          merged === saved?.transcript && current === saved.feed ? current : feedFromHistory(merged.events),
        );
        saver.flush();
        setIsShowingSaved(false);
      },
      (failure) => {
        if (!isCurrent) return;
        readSaved();
        olderPages.resume();
        settleLoad((current) => current);
        setError(errorMessage(failure));
      },
    );
    return () => {
      isCurrent = false;
      liveBatch.discard();
      liveDuringLoad.end();
    };
  }, [client, chatId, status, liveDuringLoad, loadedHistory, olderPages, liveBatch, saver, rememberLive, readSaved]);

  const loadOlder = useCallback(() => {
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
  }, [client, chatId, status, olderPages]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, (payload) => {
    if (payload.chatId !== chatId) return;
    const event = withTime(payload.event);
    if (liveDuringLoad.isHolding()) return liveDuringLoad.hold(event);
    if (loadedHistory.contains(event)) return;
    liveBatch.push(event);
    rememberLive([event]);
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

  const send = useCallback(
    async (text: string, attachments: readonly ImageAttachment[]) => {
      await client.call("send_message", { chatId, text, attachments });
    },
    [client, chatId],
  );

  const stop = useCallback(() => perform("interrupt_chat", {}), [perform]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    feed,
    error,
    reportProblem: setError,
    isShowingSaved,
    isReadingSaved,
    dismissError,
    send,
    stop,
    loadOlder,
    isLoadingOlder,
    isLoadingLatest,
    confirmedAskId,
    hasOlder: olderPages.hasOlder(),
  };
}
