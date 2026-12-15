import type { Chat, TaskStatus } from "@desktop/types";
import { scopeArgs, type ChatCounts, type ChatPage, type Scope } from "./board.ts";
import { CHANGED_CHATS_COMMAND, UNKNOWN_CHANGES, type ChatChanges } from "./boardCache.ts";
import { lacksCommand } from "./historyPages.ts";
import type { ChatCaller } from "./singleChat.ts";

const ACTIVE_PAGE_LIMIT = 100;

export interface ChatPageRequest {
  readonly scope: Scope;
  readonly states: TaskStatus[];
  readonly cursor: string | null;
  readonly limit: number;
}

export function chatsPage(caller: ChatCaller, { scope, ...page }: ChatPageRequest): Promise<ChatPage> {
  return caller.call<ChatPage>("list_chats_page", { ...scopeArgs(scope), ...page });
}

export async function everyChatIn(caller: ChatCaller, scope: Scope, states: TaskStatus[]): Promise<ChatPage> {
  const chats: Chat[] = [];
  let cursor: string | null = null;
  do {
    const page: ChatPage = await chatsPage(caller, { scope, states, cursor, limit: ACTIVE_PAGE_LIMIT });
    chats.push(...page.chats);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return { chats, nextCursor: null };
}

export function countsIn(caller: ChatCaller, scope: Scope): Promise<ChatCounts> {
  return caller.call<ChatCounts>("chat_counts", scopeArgs(scope));
}

export async function changedChats(caller: ChatCaller, scope: Scope, since: number): Promise<ChatChanges> {
  try {
    return await caller.call<ChatChanges>(CHANGED_CHATS_COMMAND, { ...scopeArgs(scope), since });
  } catch (failure) {
    if (!lacksCommand(failure)) throw failure;
    return UNKNOWN_CHANGES;
  }
}
