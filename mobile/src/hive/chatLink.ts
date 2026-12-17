import { hostOf } from "./discovery.ts";
import type { SavedHive } from "./savedHives.ts";

type LinkParam = string | string[] | undefined;

export interface ChatLinkParams {
  hive?: LinkParam;
  host?: LinkParam;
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

function shortNameOf(host: string): string {
  return host.split(".")[0];
}

function hiveAt(host: string, hives: SavedHive[]): SavedHive | undefined {
  const exact = hives.find((hive) => hostOf(hive.address) === host);
  if (exact) return exact;
  return hives.find((hive) => shortNameOf(hostOf(hive.address)) === shortNameOf(host));
}

function linkedHive(params: ChatLinkParams, hives: SavedHive[]): SavedHive | undefined {
  const hiveId = firstOf(params.hive);
  const named = hives.find((hive) => hive.id === hiveId);
  if (named) return named;
  const host = hostOf(firstOf(params.host));
  return host ? hiveAt(host, hives) : undefined;
}

export function chatLinkTarget(params: ChatLinkParams, hives: SavedHive[]): ChatLinkTarget | null {
  const chatId = firstOf(params.chat);
  if (!chatId) return null;
  const hive = linkedHive(params, hives);
  return hive ? { hiveId: hive.id, chatId } : null;
}

export function isChatUnder(linkKey: string, target: ChatLinkTarget, screens: readonly StackScreen[]): boolean {
  const under = screens[screens.findIndex(({ key }) => key === linkKey) - 1];
  if (under?.name !== CHAT_SCREEN) return false;
  return under.params?.hiveId === target.hiveId && under.params.chatId === target.chatId;
}
