import { Keyboard } from "react-native";
import { router } from "expo-router";
import type { Chat } from "@desktop/types";
import { hiveCacheKey } from "@/hive/deviceCache";
import { keepKnownChat } from "@/hive/savedChats";
import { savedHives } from "@/hive/savedHives";
import { NEW_SCHEDULE_ID } from "@/hive/schedules";

interface HiveFormParams {
  readonly hiveId?: string;
  readonly name?: string;
  readonly address?: string;
  readonly advanced?: string;
}

type MachinePage = "machine" | "usage" | "schedules" | "terminal" | "workspaces";

const MACHINE_PAGES = {
  machine: "/[hiveId]/machine",
  usage: "/[hiveId]/usage",
  schedules: "/[hiveId]/schedules",
  terminal: "/[hiveId]/terminal",
  workspaces: "/[hiveId]/workspaces",
} as const;

export function openHiveForm(params: HiveFormParams = {}): void {
  router.push({ pathname: "/hive-form", params: { ...params } });
}

export function openMachinePage(hiveId: string, page: MachinePage): void {
  router.push({ pathname: MACHINE_PAGES[page], params: { hiveId } });
}

export function openChatById(hiveId: string, chatId: string, lineId?: string | null): void {
  Keyboard.dismiss();
  router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId, chatId, ...(lineId ? { lineId } : {}) } });
}

export function openChat(hiveId: string, chat: Chat, lineId?: string | null): void {
  const hive = savedHives().find((saved) => saved.id === hiveId);
  if (hive) keepKnownChat(hiveCacheKey(hive), chat);
  openChatById(hiveId, chat.id, lineId);
}

export function openWorkspace(hiveId: string, workspaceId: string): void {
  router.push({ pathname: "/[hiveId]/workspaces/[workspaceId]", params: { hiveId, workspaceId } });
}

export function openFolders(hiveId: string, workspaceId: string, from: "home" | "workspace" = "home"): void {
  router.push({
    pathname: "/[hiveId]/workspaces/[workspaceId]/folders",
    params: { hiveId, workspaceId, from },
  });
}

export function openNewChat(hiveId: string, params: Readonly<Record<string, string>> = {}): void {
  router.push({ pathname: "/[hiveId]/new", params: { hiveId, ...params } });
}

export function openNewSchedule(hiveId: string): void {
  router.push({ pathname: "/[hiveId]/schedules/[scheduleId]", params: { hiveId, scheduleId: NEW_SCHEDULE_ID } });
}

export function openNotifications(): void {
  router.push("/notifications");
}

export function openSearch(hiveId: string): void {
  router.push({ pathname: "/[hiveId]/search", params: { hiveId } });
}
