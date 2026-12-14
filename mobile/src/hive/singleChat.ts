import type { Chat } from "@desktop/types";
import { lacksCommand } from "./historyPages.ts";

export const CHAT_COMMAND = "get_chat";
const CHAT_LIST_COMMAND = "list_chats";
const NOT_FOUND_MESSAGE = "chat not found";

export interface ChatCaller {
  call<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isChat(value: unknown): value is Chat {
  return isRecord(value) && typeof value.id === "string" && typeof value.title === "string";
}

export async function fetchChat(caller: ChatCaller, chatId: string): Promise<Chat> {
  try {
    return await caller.call<Chat>(CHAT_COMMAND, { chatId });
  } catch (failure) {
    if (!lacksCommand(failure)) throw failure;
    const chats = await caller.call<Chat[]>(CHAT_LIST_COMMAND);
    const found = chats.find((chat) => chat.id === chatId);
    if (!found) throw new Error(NOT_FOUND_MESSAGE);
    return found;
  }
}
