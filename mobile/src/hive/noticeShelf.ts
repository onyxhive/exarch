import type { Chat } from "@desktop/types";
import { isGuessedChat } from "./chatStateChange";
import { forgetMemoryWithHive, hiveCacheKey, readCached, writeCached } from "./deviceCache";
import {
  hasNewAcross,
  isMachineNotices,
  NEVER_LOADED,
  withChatShown,
  withListedSeen,
  withNoticeSeen,
  type MachineNotices,
  type Notice,
} from "./notices";
import { savedHives } from "./savedHives";

export type NoticesByMachine = ReadonlyMap<string, MachineNotices>;

const listeners = new Set<() => void>();
const answeredMachines = new Set<string>();
let noticesByMachine: NoticesByMachine = new Map();

forgetMemoryWithHive((isForgotten) => {
  noticesByMachine = new Map([...noticesByMachine].filter(([cacheKey]) => !isForgotten(cacheKey)));
  [...answeredMachines].filter(isForgotten).forEach((cacheKey) => answeredMachines.delete(cacheKey));
});

function noticesKey(cacheKey: string): string {
  return `${cacheKey}:notices`;
}

function announce(): void {
  listeners.forEach((listener) => listener());
}

function notices(cacheKey: string): MachineNotices {
  const known = noticesByMachine.get(cacheKey);
  if (known) return known;
  const saved = readCached(noticesKey(cacheKey), isMachineNotices) ?? NEVER_LOADED;
  noticesByMachine = new Map([...noticesByMachine, [cacheKey, saved]]);
  return saved;
}

export function subscribeToNotices(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function savedNotices(): NoticesByMachine {
  savedHives().forEach((hive) => notices(hiveCacheKey(hive)));
  return noticesByMachine;
}

export function changeNotices(cacheKey: string, change: (current: MachineNotices) => MachineNotices): void {
  const current = notices(cacheKey);
  const changed = change(current);
  if (changed === current) return;
  noticesByMachine = new Map([...noticesByMachine, [cacheKey, changed]]);
  writeCached(noticesKey(cacheKey), JSON.stringify(changed));
  announce();
}

export function markMachineAnswered(cacheKey: string): void {
  if (answeredMachines.has(cacheKey)) return;
  answeredMachines.add(cacheKey);
  announce();
}

export function isAwaitingFirstNotices(): boolean {
  return savedHives()
    .map(hiveCacheKey)
    .some((cacheKey) => notices(cacheKey).seenUntil === null && !answeredMachines.has(cacheKey));
}

export function hasNewNotices(): boolean {
  return hasNewAcross(
    savedHives().map((hive) => ({
      hiveId: hive.id,
      name: hive.name,
      notices: notices(hiveCacheKey(hive)),
      workspaces: null,
    })),
  );
}

export function markListedSeen(listed: readonly Notice[]): void {
  savedHives().forEach((hive) => {
    const chats = listed.filter(({ hiveId }) => hiveId === hive.id).map(({ chat }) => chat);
    changeNotices(hiveCacheKey(hive), (current) => withListedSeen(current, chats));
  });
}

export function markNoticeSeen(hiveId: string, chatId: string): void {
  const hive = savedHives().find(({ id }) => id === hiveId);
  if (hive) markChatOpened(hiveCacheKey(hive), chatId);
}

export function markChatOpened(cacheKey: string, chatId: string): void {
  changeNotices(cacheKey, (current) => withNoticeSeen(current, chatId));
}

export function markChatShown(cacheKey: string, chat: Chat): void {
  if (!isGuessedChat(chat)) changeNotices(cacheKey, (current) => withChatShown(current, chat));
}
