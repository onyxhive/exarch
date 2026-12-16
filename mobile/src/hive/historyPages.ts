import type { ChatFeed } from "@desktop/feed";
import type { FeedItem } from "@desktop/types";
import type { LineEvent } from "./loadBuffer";

export const HISTORY_PAGE_COMMAND = "load_chat_history_page";
export const FULL_HISTORY_COMMAND = "load_chat_history";
const MISSING_COMMAND_MESSAGES = ["not allowed remotely", "unknown command"];

export interface HistoryPage {
  readonly events: LineEvent[];
  readonly beforeCursor: string | null;
}

export interface OlderPageRequest {
  readonly before: string;
  readonly token: symbol;
}

export function wholeHistory(events: LineEvent[]): HistoryPage {
  return { events, beforeCursor: null };
}

export function lacksCommand(failure: unknown): boolean {
  const message = failure instanceof Error ? failure.message : String(failure);
  return MISSING_COMMAND_MESSAGES.some((missing) => message.startsWith(missing));
}

export function withOlderItems(feed: ChatFeed, olderItems: readonly FeedItem[]): ChatFeed {
  const loadedIds = new Set(feed.items.map((item) => item.id));
  const unseen = olderItems.filter((item) => !loadedIds.has(item.id));
  return { ...feed, items: [...unseen, ...feed.items] };
}

export class OlderPages {
  private before: string | null = null;
  private inFlight: symbol | null = null;
  private isPaused = false;

  reset(before: string | null): void {
    this.before = before;
    this.inFlight = null;
    this.isPaused = false;
  }

  pause(): void {
    this.inFlight = null;
    this.isPaused = true;
  }

  resume(): void {
    this.isPaused = false;
  }

  hasOlder(): boolean {
    return this.before !== null;
  }

  nextRequest(): OlderPageRequest | null {
    if (this.isPaused || this.before === null || this.inFlight !== null) return null;
    return { before: this.before, token: Symbol(this.before) };
  }

  start(request: OlderPageRequest): void {
    this.inFlight = request.token;
  }

  isCurrent(request: OlderPageRequest): boolean {
    return this.inFlight === request.token;
  }

  settle(request: OlderPageRequest, before: string | null): void {
    if (!this.isCurrent(request)) return;
    this.before = before;
    this.inFlight = null;
  }
}
