import type { Chat } from "@desktop/types";
import { isBlocked, type HomeRow } from "./homeSections.ts";

export const READY_CHATS = 4;

function chatsOf(row: HomeRow): readonly Chat[] {
  if (row.kind === "requests") return row.chats;
  return row.kind === "chat" || row.kind === "request" ? [row.chat] : [];
}

export function likelyChats(rows: readonly HomeRow[]): Chat[] {
  return rows.flatMap(chatsOf).slice(0, READY_CHATS);
}

export function chatsToFetch(chats: readonly Chat[], savedVersionOf: (chatId: string) => number | undefined): Chat[] {
  return chats.filter((chat) => {
    const needsYou = isBlocked(chat) || chat.state === "review";
    return needsYou && savedVersionOf(chat.id) !== chat.updatedAt;
  });
}
