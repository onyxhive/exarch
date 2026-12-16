import { isAutomaticText, startsAutomaticTurn } from "../../../src/automaticText.ts";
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

function isDated(event: LineEvent): boolean {
  return event.happenedAt !== undefined;
}

function lacksItsTime(event: LineEvent): boolean {
  return (event.kind === "userText" || event.kind === "text") && !isDated(event);
}

function contentOf(event: LineEvent): string {
  return JSON.stringify({ ...event, happenedAt: undefined });
}

function isUpToDate(saved: LineEvent, latest: LineEvent): boolean {
  if (saved === latest) return true;
  if (isDated(latest) && !isDated(saved)) return false;
  return contentOf(saved) === contentOf(latest);
}

function areUpToDate(saved: readonly LineEvent[], latest: readonly LineEvent[]): boolean {
  return saved.length === latest.length && saved.every((event, index) => isUpToDate(event, latest[index]));
}

function withSavedTimes(events: LineEvent[], saved: readonly LineEvent[]): LineEvent[] {
  const times = new Map(saved.map((event) => [event.lineId, event.happenedAt]));
  const isAnyKnown = events.some((event) => !isDated(event) && event.lineId && times.get(event.lineId));
  if (!isAnyKnown) return events;
  return events.map((event) =>
    isDated(event) || !event.lineId ? event : { ...event, happenedAt: times.get(event.lineId) },
  );
}

function isTurnBreak(event: LineEvent): boolean {
  if (event.kind === "userText") return startsAutomaticTurn(event.text) || !isAutomaticText(event.text);
  return event.kind === "turnEnded";
}

function isAgentOutput(event: LineEvent): boolean {
  return event.kind === "text" || event.kind === "toolStarted";
}

function withBreakAfter(events: LineEvent[], lineId: string, turnBreak: LineEvent): LineEvent[] {
  const at = events.findLastIndex((event) => event.lineId === lineId) + 1;
  const next = events.slice(at).find((event) => isTurnBreak(event) || isAgentOutput(event));
  if (isTurnBreak(events[at - 1]) || (next && isTurnBreak(next))) return events;
  return [...events.slice(0, at), turnBreak, ...events.slice(at)];
}

function withSavedTurnBreaks(events: LineEvent[], saved: readonly LineEvent[]): LineEvent[] {
  const lineIds = lineIdsOf(events);
  let kept = events;
  let lastLineId: string | null = null;
  for (const event of saved) {
    if (event.lineId && lineIds.has(event.lineId)) lastLineId = event.lineId;
    else if (event.kind === "turnEnded" && lastLineId) kept = withBreakAfter(kept, lastLineId, event);
  }
  return kept;
}

function savedBefore(page: HistoryPage, cached: CachedTranscript): readonly LineEvent[] {
  const pageLineIds = lineIdsOf(page.events);
  const overlapAt = cached.events.findIndex((event) => event.lineId !== undefined && pageLineIds.has(event.lineId));
  const older = cached.events.slice(0, Math.max(0, overlapAt));
  return older.some(lacksItsTime) && page.events.some(isDated) ? [] : older;
}

function joined(cached: CachedTranscript, page: HistoryPage): CachedTranscript {
  const older = savedBefore(page, cached);
  const newest = withSavedTurnBreaks(withSavedTimes(page.events, cached.events), cached.events);
  if (older.length === 0 || older.length + newest.length > MAX_CACHED_EVENTS) {
    return newest === page.events ? page : { ...page, events: newest };
  }
  return { events: [...older, ...newest], beforeCursor: cached.beforeCursor };
}

export function withNewestPage(cached: CachedTranscript | null, page: HistoryPage): CachedTranscript {
  if (!cached) return page;
  const latest = joined(cached, page);
  return areUpToDate(cached.events, latest.events) ? cached : latest;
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
