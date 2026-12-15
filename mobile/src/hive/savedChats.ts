import type { Chat } from "@desktop/types";
import { forgetCached, forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import { RecentMap } from "./recentMap";
import { isChat } from "./singleChat";

const KNOWN_CHATS = { maxEntries: 40, maxBytes: Infinity };
const knownChats = new RecentMap<Chat>(KNOWN_CHATS);

forgetMemoryWithHive((isForgotten) => knownChats.forget(isForgotten));

function chatKey(cacheKey: string, chatId: string): string {
  return `${cacheKey}:chat:${chatId}`;
}

export function knownChat(cacheKey: string, chatId: string): Chat | null {
  const key = chatKey(cacheKey, chatId);
  return knownChats.get(key) ?? readCached(key, isChat);
}

export function keepKnownChat(cacheKey: string, chat: Chat): void {
  knownChats.keep({ key: chatKey(cacheKey, chat.id), value: chat, bytes: 0 });
}

export function saveChat(cacheKey: string, chat: Chat): void {
  keepKnownChat(cacheKey, chat);
  writeCached(chatKey(cacheKey, chat.id), JSON.stringify(chat));
}

export function forgetSavedChat(cacheKey: string, chatId: string): void {
  forgetCached(chatKey(cacheKey, chatId));
}
