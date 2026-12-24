import { useEffect, useRef, useState } from "react";
import { listen } from "./backend";
import {
  CHAT_EVENT,
  CHAT_OPTION_REJECTED,
  CHAT_UPDATED,
  type ChatEventPayload,
  type OptionRejectedPayload,
} from "./agentEvents";
import { api, type ChatOptions } from "./api";
import type { ChatStart } from "./components/NewChat";
import {
  EMPTY_FEED,
  feedFromHistory,
  reduceFeed,
  reduceLiveFeed,
  withSentMessage,
  type ChatFeed,
} from "./feed";
import { LoadedHistory, type LineEvent } from "./loadedHistory";
import { isActiveMachineOnline, useReconnections } from "./machines";
import { titleFrom } from "./tasks";
import type { Chat, ImageAttachment, PermissionDecision, RuleScope, TaskStatus } from "./types";

export interface ChatsInput {
  onError: (message: string) => void;
  onStateChange: (chat: Chat, previous: TaskStatus | undefined) => void;
}

const OFFLINE_SEND = "The machine is reconnecting, so the message was not sent";
const MAX_RESYNC_FAILURES = 2;
const TOO_LARGE_ANSWER = "The machine's answer was too large to receive";

function isTooLargeAnswer(error: unknown): boolean {
  return String(error).includes(TOO_LARGE_ANSWER);
}

function withLiveAfter(history: LineEvent[], live: LineEvent[]): ChatFeed {
  const loaded = new LoadedHistory();
  loaded.record(history);
  return live.filter((event) => !loaded.contains(event)).reduce(reduceLiveFeed, feedFromHistory(history));
}

export function useChats(input: ChatsInput) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [feeds, setFeeds] = useState<Record<string, ChatFeed>>({});
  const chatsRef = useRef(chats);
  const requestedHistories = useRef(new Set<string>());
  const resyncFailures = useRef(new Map<string, number>());
  const liveDuringLoad = useRef(new Map<string, LineEvent[]>());
  const inputRef = useRef(input);
  chatsRef.current = chats;
  inputRef.current = input;

  function report(error: unknown) {
    inputRef.current.onError(String(error));
  }

  function updateFeed(chatId: string, update: (feed: ChatFeed) => ChatFeed) {
    setFeeds((current) => ({ ...current, [chatId]: update(current[chatId] ?? EMPTY_FEED) }));
  }

  function upsertChat(updated: Chat) {
    setChats((current) =>
      current.some((chat) => chat.id === updated.id)
        ? current.map((chat) => (chat.id === updated.id ? updated : chat))
        : [updated, ...current],
    );
  }

  useEffect(() => {
    api.listChats().then(setChats, report);
    const subscriptions = [
      listen<ChatEventPayload>(CHAT_EVENT, ({ payload }) => {
        const { chatId, event } = payload;
        const held = liveDuringLoad.current.get(chatId);
        if (held) {
          held.push(event);
          return;
        }
        if (!requestedHistories.current.has(chatId)) return;
        updateFeed(chatId, (feed) => reduceLiveFeed(feed, event));
      }),
      listen<Chat>(CHAT_UPDATED, ({ payload }) => {
        const previous = chatsRef.current.find((chat) => chat.id === payload.id)?.state;
        upsertChat(payload);
        if (previous !== payload.state) inputRef.current.onStateChange(payload, previous);
      }),
      listen<OptionRejectedPayload>(CHAT_OPTION_REJECTED, ({ payload }) => report(payload.message)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.then((unlisten) => unlisten()));
  }, []);

  async function deliveryProblem(chatId: string, text: string, attachments: ImageAttachment[]): Promise<string | null> {
    try {
      await api.sendMessage(chatId, text, attachments);
      return null;
    } catch (error) {
      report(error);
      return String(error);
    }
  }

  async function send(chatId: string, text: string, attachments: ImageAttachment[]): Promise<boolean> {
    if (!isActiveMachineOnline()) {
      report(OFFLINE_SEND);
      return false;
    }
    return (await deliveryProblem(chatId, text, attachments)) === null;
  }

  async function sendFirstMessage(chatId: string, text: string, attachments: ImageAttachment[]) {
    const problem = await deliveryProblem(chatId, text, attachments);
    if (problem === null) return;
    const unsent = (feed: ChatFeed) => withSentMessage(feed, text, attachments);
    updateFeed(chatId, (feed) => reduceFeed(unsent(feed), { kind: "processExited", message: problem }));
  }

  async function startChat(start: ChatStart): Promise<Chat | null> {
    const { text, attachments, ...choice } = start;
    try {
      const chat = await api.createChat({ ...choice, title: titleFrom(text) });
      upsertChat(chat);
      requestedHistories.current.add(chat.id);
      setFeeds((current) => ({ ...current, [chat.id]: EMPTY_FEED }));
      void sendFirstMessage(chat.id, text, attachments);
      return chat;
    } catch (error) {
      report(error);
      return null;
    }
  }

  async function decide(chatId: string, requestId: string, decision: PermissionDecision, suggestion?: RuleScope) {
    try {
      await api.answerPermission(chatId, requestId, decision, suggestion);
    } catch (error) {
      report(error);
    }
  }

  async function answer(chatId: string, requestId: string, answers: Record<string, string>) {
    try {
      await api.answerQuestion(chatId, requestId, answers);
    } catch (error) {
      report(error);
    }
  }

  async function stop(chatId: string) {
    try {
      await api.interruptChat(chatId);
    } catch (error) {
      report(error);
    }
  }

  async function fetchFeed(chatId: string): Promise<ChatFeed> {
    liveDuringLoad.current.set(chatId, []);
    try {
      const history = await api.loadChatHistory(chatId);
      return withLiveAfter(history, liveDuringLoad.current.get(chatId) ?? []);
    } finally {
      liveDuringLoad.current.delete(chatId);
    }
  }

  async function loadHistory(chatId: string) {
    if (resyncFailures.current.delete(chatId)) {
      void resyncHistory(chatId);
      return;
    }
    if (requestedHistories.current.has(chatId)) return;
    requestedHistories.current.add(chatId);
    try {
      const feed = await fetchFeed(chatId);
      setFeeds((current) => (current[chatId] ? current : { ...current, [chatId]: feed }));
    } catch (error) {
      requestedHistories.current.delete(chatId);
      report(error);
    }
  }

  function countResyncFailure(chatId: string, error: unknown) {
    if (!isTooLargeAnswer(error)) return;
    resyncFailures.current.set(chatId, (resyncFailures.current.get(chatId) ?? 0) + 1);
  }

  async function resyncHistory(chatId: string) {
    try {
      const feed = await fetchFeed(chatId);
      resyncFailures.current.delete(chatId);
      setFeeds((current) => ({ ...current, [chatId]: feed }));
    } catch (error) {
      countResyncFailure(chatId, error);
      report(error);
    }
  }

  async function resyncAll() {
    await api.listChats().then(setChats, report);
    for (const chatId of [...requestedHistories.current].filter(isWorthResyncing)) {
      if (!isActiveMachineOnline()) return;
      await resyncHistory(chatId);
    }
  }

  function isWorthResyncing(chatId: string): boolean {
    return (resyncFailures.current.get(chatId) ?? 0) < MAX_RESYNC_FAILURES;
  }

  const reconnections = useReconnections();

  useEffect(() => {
    if (reconnections === 0) return;
    void resyncAll();
  }, [reconnections]);

  async function changeOptions(chatId: string, update: Partial<ChatOptions>) {
    const chat = chatsRef.current.find((candidate) => candidate.id === chatId);
    if (!chat) return;
    const { command, model, effort, permissionMode, fastMode, ultracode, agent } = chat;
    const current = { command, model, effort, permissionMode, fastMode, ultracode, agent };
    try {
      upsertChat(await api.updateChatOptions(chatId, { ...current, ...update }));
    } catch (error) {
      report(error);
    }
  }

  async function setState(chatId: string, state: TaskStatus) {
    try {
      upsertChat(await api.setChatState(chatId, state));
    } catch (error) {
      report(error);
    }
  }

  return { chats, feeds, startChat, send, decide, answer, stop, setState, loadHistory, upsertChat, changeOptions };
}
