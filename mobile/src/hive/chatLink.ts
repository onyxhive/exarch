import { hostOf } from "./discovery.ts";
import type { SavedHive } from "./savedHives.ts";

type LinkParam = string | string[] | undefined;

export interface ChatLinkParams {
  host?: LinkParam;
  chat?: LinkParam;
}

export interface ChatLinkTarget {
  hiveId: string;
  chatId: string;
}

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

export function chatLinkTarget(params: ChatLinkParams, hives: SavedHive[]): ChatLinkTarget | null {
  const host = hostOf(firstOf(params.host));
  const chatId = firstOf(params.chat);
  if (!host || !chatId) return null;
  const hive = hiveAt(host, hives);
  return hive ? { hiveId: hive.id, chatId } : null;
}
