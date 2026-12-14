import type { Chat } from "@desktop/types";
import { lacksCommand } from "./historyPages.ts";

export const SEARCH_COMMAND = "search_chats";
export const MAX_SEARCH_CHARS = 200;
const OUTDATED_HIVE_MESSAGE = "Update Onyx Hive on this machine to search sessions";

export type MatchedIn = "title" | "user" | "agent";

export interface ChatSearchHit {
  readonly chat: Chat;
  readonly matchedIn: MatchedIn;
  readonly lineId: string | null;
  readonly snippet: string;
}

export interface ChatSearchPage {
  readonly hits: ChatSearchHit[];
  readonly nextCursor: string | null;
}

export interface SearchCaller {
  call<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

export function searchTextOf(query: string): string {
  return query.trim().slice(0, MAX_SEARCH_CHARS);
}

export function withNextPage(current: ChatSearchPage, next: ChatSearchPage): ChatSearchPage {
  const shown = new Set(current.hits.map((hit) => hit.chat.id));
  const fresh = next.hits.filter((hit) => !shown.has(hit.chat.id));
  return { hits: [...current.hits, ...fresh], nextCursor: next.nextCursor };
}

export function snippetOf(hit: ChatSearchHit): string | null {
  return hit.matchedIn === "title" ? null : hit.snippet;
}

export async function fetchSearchPage(caller: SearchCaller, text: string, cursor?: string): Promise<ChatSearchPage> {
  try {
    return await caller.call<ChatSearchPage>(SEARCH_COMMAND, cursor ? { query: text, cursor } : { query: text });
  } catch (failure) {
    if (lacksCommand(failure)) throw new Error(OUTDATED_HIVE_MESSAGE);
    throw failure;
  }
}
