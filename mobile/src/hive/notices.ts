import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import { isChat } from "./singleChat.ts";

export type NoticeReason = "approval" | "question" | "finished" | "failed";

export interface Notice {
  readonly key: string;
  readonly hiveId: string;
  readonly machineName: string;
  readonly chat: Chat;
  readonly reason: NoticeReason;
  readonly happenedAt: number;
  readonly isNew: boolean;
  readonly workspaceName: string | null;
  readonly projectName: string | null;
}

export interface MachineNotices {
  readonly chats: readonly Chat[];
  readonly seenUntil: number | null;
  readonly seenChats: Readonly<Record<string, number>>;
}

export interface NoticeMachine {
  readonly hiveId: string;
  readonly name: string;
  readonly notices: MachineNotices;
  readonly workspaces: readonly Workspace[] | null;
}

type SeenMoments = Pick<MachineNotices, "seenUntil" | "seenChats">;

export const MAX_NOTICES = 100;
export const NEVER_LOADED: MachineNotices = { chats: [], seenUntil: null, seenChats: {} };

const NEVER = 0;
const REASONS: Partial<Record<TaskStatus, NoticeReason>> = {
  permission: "approval",
  question: "question",
  review: "finished",
  failed: "failed",
};

export const NOTICE_STATES = Object.keys(REASONS) as TaskStatus[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isNoticeChat(value: unknown): value is Chat {
  if (!isRecord(value) || !isChat(value)) return false;
  const texts = [value.state, value.workspaceId, value.projectId];
  const times = [value.createdAt, value.updatedAt];
  return texts.every((text) => typeof text === "string") && times.every((time) => typeof time === "number");
}

export function isMachineNotices(value: unknown): value is MachineNotices {
  if (!isRecord(value) || !Array.isArray(value.chats) || !isRecord(value.seenChats)) return false;
  const hasSeenUntil = value.seenUntil === null || typeof value.seenUntil === "number";
  const areMoments = Object.values(value.seenChats).every((moment) => typeof moment === "number");
  return hasSeenUntil && areMoments && value.chats.every(isNoticeChat);
}

export function needsNotice(chat: Chat): boolean {
  return REASONS[chat.state] !== undefined;
}

function hasEverRun(chat: Chat): boolean {
  return chat.updatedAt > chat.createdAt;
}

function byNewest(first: Chat, second: Chat): number {
  if (first.updatedAt !== second.updatedAt) return second.updatedAt - first.updatedAt;
  return first.id < second.id ? 1 : -1;
}

function listed(chats: readonly Chat[]): Chat[] {
  return chats
    .filter((chat) => needsNotice(chat) && hasEverRun(chat))
    .sort(byNewest)
    .slice(0, MAX_NOTICES);
}

function newestMoment(chats: readonly Chat[]): number {
  return chats[0]?.updatedAt ?? NEVER;
}

function isUnseen({ seenUntil, seenChats }: SeenMoments, chatId: string, happenedAt: number): boolean {
  return seenUntil !== null && happenedAt > seenUntil && happenedAt > (seenChats[chatId] ?? NEVER);
}

export function hasUnseen(notices: MachineNotices): boolean {
  return notices.chats.some((chat) => isUnseen(notices, chat.id, chat.updatedAt));
}

export function withRefreshedChats(notices: MachineNotices, refreshed: readonly Chat[]): MachineNotices {
  const chats = listed(refreshed);
  return { ...notices, chats, seenUntil: notices.seenUntil ?? newestMoment(chats) };
}

export function withForgottenMoments(notices: MachineNotices): MachineNotices {
  const { chats, seenChats, seenUntil } = notices;
  const listedIds = new Set(chats.map(({ id }) => id));
  const kept = Object.entries(seenChats).filter(([id, moment]) => listedIds.has(id) && moment > (seenUntil ?? NEVER));
  return { ...notices, seenChats: Object.fromEntries(kept) };
}

export function withChatChanged(notices: MachineNotices, chat: Chat): MachineNotices {
  const others = notices.chats.filter(({ id }) => id !== chat.id);
  const wasListed = others.length < notices.chats.length;
  const chats = listed([...others, chat]);
  const isListed = chats.some(({ id }) => id === chat.id);
  return wasListed || isListed ? { ...notices, chats } : notices;
}

export function withChatShown(notices: MachineNotices, chat: Chat): MachineNotices {
  const { seenChats, seenUntil } = notices;
  const known = Math.max(seenUntil ?? NEVER, seenChats[chat.id] ?? NEVER);
  if (!needsNotice(chat) || chat.updatedAt <= known) return notices;
  return { ...notices, seenChats: { ...seenChats, [chat.id]: chat.updatedAt } };
}

export function withNoticeSeen(notices: MachineNotices, chatId: string): MachineNotices {
  const chat = notices.chats.find(({ id }) => id === chatId);
  return chat ? withChatShown(notices, chat) : notices;
}

export function withListedSeen(notices: MachineNotices, listedChats: readonly Chat[]): MachineNotices {
  const { seenUntil } = notices;
  if (seenUntil === null) return notices;
  const seen = listedChats.reduce(withChatShown, notices);
  if (seen === notices) return notices;
  if (hasUnseen(seen)) return withForgottenMoments(seen);
  return withForgottenMoments({ ...seen, seenUntil: Math.max(seenUntil, newestMoment(seen.chats)) });
}

export function hasUnnamedChats(notices: MachineNotices, workspaces: readonly Workspace[] | null): boolean {
  const projectIds = new Set(workspaces?.flatMap(({ projects }) => projects.map(({ id }) => id)));
  return notices.chats.some(({ projectId }) => !projectIds.has(projectId));
}

function noticesOn({ hiveId, name, notices, workspaces }: NoticeMachine): Notice[] {
  return notices.chats.flatMap((chat): Notice[] => {
    const reason = REASONS[chat.state];
    if (!reason) return [];
    const workspace = workspaces?.find(({ id }) => id === chat.workspaceId);
    const project = workspace?.projects.find(({ id }) => id === chat.projectId);
    return [
      {
        key: `${hiveId}:${chat.id}`,
        hiveId,
        machineName: name,
        chat,
        reason,
        happenedAt: chat.updatedAt,
        isNew: isUnseen(notices, chat.id, chat.updatedAt),
        workspaceName: workspace?.name ?? null,
        projectName: project?.name ?? null,
      },
    ];
  });
}

export function noticesAcross(machines: readonly NoticeMachine[]): Notice[] {
  return machines
    .flatMap(noticesOn)
    .sort((first, second) => second.happenedAt - first.happenedAt)
    .slice(0, MAX_NOTICES);
}

export function hasNewAcross(machines: readonly NoticeMachine[]): boolean {
  return machines.some(({ notices }) => hasUnseen(notices)) && noticesAcross(machines).some(({ isNew }) => isNew);
}
