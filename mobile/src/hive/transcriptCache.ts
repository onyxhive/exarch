import type { HistoryPage } from "./historyPages.ts";
import type { LineEvent } from "./loadBuffer.ts";

export interface CachedTranscript {
  readonly events: readonly LineEvent[];
  readonly beforeCursor: string | null;
}

export interface CachedChat {
  readonly chatId: string;
  readonly bytes: number;
}

export interface TranscriptLimits {
  readonly maxChats: number;
  readonly maxBytes: number;
}

export interface RecentTranscripts {
  readonly kept: CachedChat[];
  readonly evicted: string[];
}

export const MAX_CACHED_EVENTS = 300;

function lineIdsOf(events: readonly LineEvent[]): Set<string> {
  return new Set(events.flatMap((event) => (event.lineId ? [event.lineId] : [])));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isCachedTranscript(value: unknown): value is CachedTranscript {
  if (!isRecord(value) || !Array.isArray(value.events)) return false;
  return value.beforeCursor === null || typeof value.beforeCursor === "string";
}

export function isCachedChatList(value: unknown): value is CachedChat[] {
  if (!Array.isArray(value)) return false;
  return value.every((entry) => isRecord(entry) && typeof entry.chatId === "string" && typeof entry.bytes === "number");
}

export function withNewestPage(cached: CachedTranscript | null, page: HistoryPage): CachedTranscript {
  if (!cached) return page;
  const pageLineIds = lineIdsOf(page.events);
  const overlapAt = cached.events.findIndex((event) => event.lineId !== undefined && pageLineIds.has(event.lineId));
  if (overlapAt <= 0) return page;
  const events = [...cached.events.slice(0, overlapAt), ...page.events];
  if (events.length > MAX_CACHED_EVENTS) return page;
  return { events, beforeCursor: cached.beforeCursor };
}

export function isSavedEvent(event: LineEvent): boolean {
  return event.kind !== "textDelta";
}

export function withLiveEvents(transcript: CachedTranscript, events: readonly LineEvent[]): CachedTranscript {
  const saved = events.filter(isSavedEvent);
  if (saved.length === 0) return transcript;
  return { ...transcript, events: [...transcript.events, ...saved] };
}

export function withTranscriptUsed(
  recent: readonly CachedChat[],
  used: CachedChat,
  limits: TranscriptLimits,
): RecentTranscripts {
  const ordered = [used, ...recent.filter((chat) => chat.chatId !== used.chatId)];
  const kept: CachedChat[] = [];
  let bytes = 0;
  for (const chat of ordered) {
    const fits = kept.length === 0 || (kept.length < limits.maxChats && bytes + chat.bytes <= limits.maxBytes);
    if (!fits) break;
    kept.push(chat);
    bytes += chat.bytes;
  }
  return { kept, evicted: ordered.slice(kept.length).map((chat) => chat.chatId) };
}
