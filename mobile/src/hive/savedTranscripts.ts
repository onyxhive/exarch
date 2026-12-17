import { feedFromHistory, type ChatFeed } from "@desktop/feed";
import { forgetCached, forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import type { HistoryPage } from "./historyPages";
import { RecentMap } from "./recentMap";
import { forgetSavedChat } from "./savedChats";
import {
  isCachedChatList,
  isCachedTranscript,
  withNewestPage,
  withTranscriptUsed,
  type CachedChat,
  type CachedTranscript,
} from "./transcriptCache";

export interface ReadyChat {
  readonly transcript: CachedTranscript;
  readonly feed: ChatFeed;
}

export interface TranscriptToSave {
  readonly chatId: string;
  readonly transcript: CachedTranscript;
  readonly chatUpdatedAt?: number;
}

export interface NewestPage {
  readonly chatId: string;
  readonly page: HistoryPage;
  readonly chatUpdatedAt: number;
}

const TRANSCRIPT_LIMITS = { maxChats: 30, maxBytes: 8 * 1024 * 1024 };
const READY_LIMITS = { maxEntries: 12, maxBytes: 4 * 1024 * 1024 };
const recentByHive = new Map<string, CachedChat[]>();
const transcripts = new RecentMap<CachedTranscript>(READY_LIMITS);
const readyChats = new RecentMap<ReadyChat>(READY_LIMITS);

forgetMemoryWithHive((isForgotten) => {
  [...recentByHive.keys()].filter(isForgotten).forEach((key) => recentByHive.delete(key));
  transcripts.forget(isForgotten);
  readyChats.forget(isForgotten);
});

function recentKey(cacheKey: string): string {
  return `${cacheKey}:transcripts`;
}

function transcriptKey(cacheKey: string, chatId: string): string {
  return `${cacheKey}:transcript:${chatId}`;
}

function recentOf(cacheKey: string): CachedChat[] {
  const known = recentByHive.get(cacheKey);
  if (known) return known;
  const saved = readCached(recentKey(cacheKey), isCachedChatList) ?? [];
  recentByHive.set(cacheKey, saved);
  return saved;
}

function entryOf(cacheKey: string, chatId: string): CachedChat | undefined {
  return recentOf(cacheKey).find((entry) => entry.chatId === chatId);
}

function savedTranscript(cacheKey: string, chatId: string): CachedTranscript | null {
  const key = transcriptKey(cacheKey, chatId);
  return transcripts.get(key) ?? (entryOf(cacheKey, chatId) ? readCached(key, isCachedTranscript) : null);
}

export function savedVersionOf(cacheKey: string, chatId: string): number | undefined {
  return entryOf(cacheKey, chatId)?.chatUpdatedAt;
}

export function keptReadyChat(cacheKey: string, chatId: string): ReadyChat | null {
  const key = transcriptKey(cacheKey, chatId);
  const transcript = transcripts.get(key);
  const ready = readyChats.get(key);
  return transcript && ready?.transcript === transcript ? ready : null;
}

export function readyChat(cacheKey: string, chatId: string): ReadyChat | null {
  const key = transcriptKey(cacheKey, chatId);
  const transcript = savedTranscript(cacheKey, chatId);
  if (!transcript) return null;
  const ready = readyChats.get(key);
  return ready?.transcript === transcript ? ready : { transcript, feed: feedFromHistory(transcript.events) };
}

export function prepareChat(cacheKey: string, chatId: string): void {
  const ready = readyChat(cacheKey, chatId);
  if (!ready) return;
  const key = transcriptKey(cacheKey, chatId);
  const bytes = entryOf(cacheKey, chatId)?.bytes ?? 0;
  transcripts.keep({ key, value: ready.transcript, bytes });
  readyChats.keep({ key, value: ready, bytes });
}

export function saveTranscript(cacheKey: string, { chatId, transcript, chatUpdatedAt }: TranscriptToSave): void {
  const key = transcriptKey(cacheKey, chatId);
  const serialized = JSON.stringify(transcript);
  const used = { chatId, bytes: serialized.length, chatUpdatedAt };
  const { kept, evicted } = withTranscriptUsed(recentOf(cacheKey), used, TRANSCRIPT_LIMITS);
  recentByHive.set(cacheKey, kept);
  transcripts.keep({ key, value: transcript, bytes: serialized.length });
  writeCached(key, serialized);
  writeCached(recentKey(cacheKey), JSON.stringify(kept));
  evicted.forEach((evictedId) => {
    forgetCached(transcriptKey(cacheKey, evictedId));
    forgetSavedChat(cacheKey, evictedId);
  });
}

export function saveNewestPage(cacheKey: string, { chatId, page, chatUpdatedAt }: NewestPage): void {
  const transcript = withNewestPage(savedTranscript(cacheKey, chatId), page);
  saveTranscript(cacheKey, { chatId, transcript, chatUpdatedAt });
}
