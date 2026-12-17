import type { SavedHive } from "./savedHives.ts";

type LinkParam = string | string[] | undefined;

export interface ChatLinkParams {
  hive?: LinkParam;
  chat?: LinkParam;
}

export interface ChatLinkTarget {
  hiveId: string;
  chatId: string;
}

interface StackScreen {
  readonly key: string;
  readonly name: string;
  readonly params?: Partial<ChatLinkTarget>;
}

const CHAT_SCREEN = "[hiveId]/[chatId]";

function firstOf(param: LinkParam): string {
  const value = Array.isArray(param) ? param[0] : param;
  return value?.trim() ?? "";
}

export function chatLinkTarget(params: ChatLinkParams, hives: SavedHive[]): ChatLinkTarget | null {
  const chatId = firstOf(params.chat);
  if (!chatId) return null;
  const hiveId = firstOf(params.hive);
  const hive = hives.find((saved) => saved.id === hiveId);
  return hive ? { hiveId: hive.id, chatId } : null;
}

export function isChatUnder(linkKey: string, target: ChatLinkTarget, screens: readonly StackScreen[]): boolean {
  const under = screens[screens.findIndex(({ key }) => key === linkKey) - 1];
  if (under?.name !== CHAT_SCREEN) return false;
  return under.params?.hiveId === target.hiveId && under.params.chatId === target.chatId;
}
