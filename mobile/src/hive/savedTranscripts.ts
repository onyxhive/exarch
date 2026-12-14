import { forgetCached, readCached, writeCached } from "./deviceCache";
import {
  isCachedChatList,
  isCachedTranscript,
  withTranscriptUsed,
  type CachedChat,
  type CachedTranscript,
} from "./transcriptCache";

const TRANSCRIPT_LIMITS = { maxChats: 30, maxBytes: 8 * 1024 * 1024 };
const recentByHive = new Map<string, CachedChat[]>();

function recentKey(cacheKey: string): string {
  return `${cacheKey}:transcripts`;
}

function transcriptKey(cacheKey: string, chatId: string): string {
  return `${cacheKey}:transcript:${chatId}`;
}

function recentOf(cacheKey: string): CachedChat[] {
  return recentByHive.get(cacheKey) ?? readCached(recentKey(cacheKey), isCachedChatList) ?? [];
}

export function savedTranscript(cacheKey: string, chatId: string): CachedTranscript | null {
  return readCached(transcriptKey(cacheKey, chatId), isCachedTranscript);
}

export function saveTranscript(cacheKey: string, chatId: string, transcript: CachedTranscript): void {
  const serialized = JSON.stringify(transcript);
  const { kept, evicted } = withTranscriptUsed(recentOf(cacheKey), { chatId, bytes: serialized.length }, TRANSCRIPT_LIMITS);
  recentByHive.set(cacheKey, kept);
  writeCached(transcriptKey(cacheKey, chatId), serialized);
  writeCached(recentKey(cacheKey), JSON.stringify(kept));
  evicted.forEach((evictedId) => forgetCached(transcriptKey(cacheKey, evictedId)));
}
