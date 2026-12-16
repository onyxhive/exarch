import type { Chat } from "@desktop/types";
import { EVERYWHERE } from "./board.ts";
import { chatsPage } from "./boardCalls.ts";
import {
  isNoticeChat,
  MAX_NOTICES,
  NOTICE_STATES,
  withForgottenMoments,
  withRefreshedChats,
  type MachineNotices,
} from "./notices.ts";
import { NoticeUpdates, type ChatUpdate } from "./noticeUpdates.ts";
import type { ChatCaller } from "./singleChat.ts";

const UNREADABLE_MESSAGE = "The machine sent an unreadable list of chats";

export async function noticeChats(caller: ChatCaller): Promise<Chat[]> {
  const request = { scope: EVERYWHERE, states: NOTICE_STATES, cursor: null, limit: MAX_NOTICES };
  const page: { readonly chats?: unknown } | null = await chatsPage(caller, request);
  if (!Array.isArray(page?.chats)) throw new Error(UNREADABLE_MESSAGE);
  return page.chats.filter(isNoticeChat);
}

export function refreshedNotices(
  notices: MachineNotices,
  chats: readonly Chat[],
  liveMeanwhile: readonly ChatUpdate[],
): MachineNotices {
  const updates = new NoticeUpdates();
  const refreshed = withRefreshedChats(notices, chats);
  return withForgottenMoments(liveMeanwhile.reduce((current, update) => updates.appliedTo(current, update), refreshed));
}
