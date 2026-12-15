import type { HistoryPage } from "./historyPages.ts";
import type { LineEvent } from "./loadBuffer.ts";
import { withRecentlyUsed } from "./recentBudget.ts";

export interface CachedTranscript {
  readonly events: LineEvent[];
  readonly beforeCursor: string | null;
}

export interface CachedChat {
  readonly chatId: string;
  readonly bytes: number;
  readonly chatUpdatedAt?: number;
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

function hasSameEvents(first: readonly LineEvent[], second: readonly LineEvent[]): boolean {
  if (first.length !== second.length) return false;
  return first.every((event, index) => {
    const other = second[index];
    return event === other || JSON.stringify(event) === JSON.stringify(other);
  });
}

function joined(cached: CachedTranscript, page: HistoryPage): CachedTranscript {
  const pageLineIds = lineIdsOf(page.events);
  const overlapAt = cached.events.findIndex((event) => event.lineId !== undefined && pageLineIds.has(event.lineId));
  if (overlapAt <= 0) return page;
  const events = [...cached.events.slice(0, overlapAt), ...page.events];
  if (events.length > MAX_CACHED_EVENTS) return page;
  return { events, beforeCursor: cached.beforeCursor };
}

export function withNewestPage(cached: CachedTranscript | null, page: HistoryPage): CachedTranscript {
  if (!cached) return page;
  const latest = joined(cached, page);
  return hasSameEvents(cached.events, latest.events) ? cached : latest;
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
  const budget = { maxEntries: limits.maxChats, maxBytes: limits.maxBytes };
  const { kept, evicted } = withRecentlyUsed(recent, used, (chat) => chat.chatId, budget);
  return { kept, evicted: evicted.map((chat) => chat.chatId) };
}
