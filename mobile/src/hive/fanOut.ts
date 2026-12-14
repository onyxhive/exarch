import type { ChatDraft, ChatOptions } from "@desktop/api";
import type { Chat, TaskStatus } from "@desktop/types";
import { SECTION_IDS, sectionOf, type SectionId } from "./board.ts";
import { isStoredRecord, rememberedPicks } from "./newSessionPicks.ts";
import type { ChatCaller } from "./singleChat.ts";

export interface RunTarget {
  hiveId: string;
  hiveName: string;
  workspaceId: string | null;
  projectId: string;
  projectName: string;
  options: ChatOptions;
  extra: string;
}

export type RunProgress =
  | { phase: "starting" }
  | { phase: "notStarted"; chatId: string | null; problem: string }
  | { phase: "started"; chatId: string; section: SectionId };

export interface FanOutRun {
  target: RunTarget;
  progress: RunProgress;
}

export interface FanOutGroup {
  id: string;
  title: string;
  prompt: string;
  createdAt: number;
  runs: FanOutRun[];
}

export interface NewGroup {
  id: string;
  title: string;
  prompt: string;
  createdAt: number;
  targets: RunTarget[];
}

export type RunStatus = "starting" | "notStarted" | SectionId;

export const MIN_MACHINES = 2;
export const RECENT_GROUP_LIMIT = 20;
export const INTERRUPTED_PROBLEM = "The app closed before this machine started";
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  waiting: "Needs you",
  running: "Running",
  starting: "Starting",
  notStarted: "Couldn't start",
  failed: "Failed",
  done: "Done",
};

const TALLY_ORDER: readonly RunStatus[] = ["waiting", "running", "starting", "notStarted", "failed", "done"];
const PROVIDER = "Claude Code";
const STARTING: RunProgress = { phase: "starting" };

export function promptFor(prompt: string, extra: string): string {
  const trimmedPrompt = prompt.trim();
  const trimmedExtra = extra.trim();
  return trimmedExtra === "" ? trimmedPrompt : `${trimmedPrompt}\n\n${trimmedExtra}`;
}

export function newGroup({ id, title, prompt, createdAt, targets }: NewGroup): FanOutGroup {
  const runs = targets.map((target) => ({ target, progress: STARTING }));
  return { id, title, prompt: prompt.trim(), createdAt, runs };
}

export function runStatusOf(progress: RunProgress): RunStatus {
  return progress.phase === "started" ? progress.section : progress.phase;
}

export function canRetry(progress: RunProgress): boolean {
  return progress.phase === "notStarted";
}

export function chatIdOf(progress: RunProgress): string | null {
  return progress.phase === "starting" ? null : progress.chatId;
}

export function withRunProgress(group: FanOutGroup, hiveId: string, progress: RunProgress): FanOutGroup {
  const runs = group.runs.map((run) => (run.target.hiveId === hiveId ? { ...run, progress } : run));
  return { ...group, runs };
}

export function withRetryStarting(group: FanOutGroup, hiveId: string): FanOutGroup {
  const run = group.runs.find((candidate) => candidate.target.hiveId === hiveId);
  if (!run || !canRetry(run.progress)) return group;
  return withRunProgress(group, hiveId, STARTING);
}

export function withChatState(group: FanOutGroup, hiveId: string, state: TaskStatus): FanOutGroup {
  const run = group.runs.find((candidate) => candidate.target.hiveId === hiveId);
  if (run?.progress.phase !== "started") return group;
  const section = sectionOf(state);
  if (run.progress.section === section) return group;
  return withRunProgress(group, hiveId, { ...run.progress, section });
}

export function restoredGroup(group: FanOutGroup): FanOutGroup {
  const runs = group.runs.map((run): FanOutRun => {
    if (run.progress.phase !== "starting") return run;
    return { ...run, progress: { phase: "notStarted", chatId: null, problem: INTERRUPTED_PROBLEM } };
  });
  return { ...group, runs };
}

export function withGroupRemembered(groups: readonly FanOutGroup[], group: FanOutGroup): FanOutGroup[] {
  const others = groups.filter((candidate) => candidate.id !== group.id);
  const isKnown = others.length < groups.length;
  const replaced = groups.map((candidate) => (candidate.id === group.id ? group : candidate));
  return (isKnown ? replaced : [group, ...others]).slice(0, RECENT_GROUP_LIMIT);
}

export function withoutGroup(groups: readonly FanOutGroup[], groupId: string): FanOutGroup[] {
  return groups.filter((group) => group.id !== groupId);
}

export function describeTally(group: FanOutGroup): string {
  const statuses = group.runs.map((run) => runStatusOf(run.progress));
  return TALLY_ORDER.flatMap((status) => {
    const count = statuses.filter((candidate) => candidate === status).length;
    return count === 0 ? [] : [`${count} ${RUN_STATUS_LABEL[status].toLowerCase()}`];
  }).join(" · ");
}

function draftOf(target: RunTarget, title: string): ChatDraft {
  return { ...target.options, projectId: target.projectId, provider: PROVIDER, title };
}

function problemOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

async function chatIdFor(caller: ChatCaller, run: FanOutRun, title: string): Promise<string> {
  const reused = chatIdOf(run.progress);
  if (reused) return reused;
  const chat = await caller.call<Chat>("create_chat", { draft: draftOf(run.target, title) });
  return chat.id;
}

export async function startRun(caller: ChatCaller, group: FanOutGroup, run: FanOutRun): Promise<RunProgress> {
  let chatId: string | null = null;
  try {
    chatId = await chatIdFor(caller, run, group.title);
    const text = promptFor(group.prompt, run.target.extra);
    await caller.call("send_message", { chatId, text, attachments: [] });
    return { phase: "started", chatId, section: "running" };
  } catch (failure) {
    return { phase: "notStarted", chatId, problem: problemOf(failure) };
  }
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function isOptionalText(value: unknown): value is string | null {
  return value === null || isText(value);
}

function chatOptionsOf(value: unknown): ChatOptions | null {
  const options = rememberedPicks({ options: value }).options;
  const { command, model, effort, permissionMode, fastMode, ultracode, agent } = options;
  if (command === undefined || model === undefined || effort === undefined) return null;
  if (permissionMode === undefined || fastMode === undefined || ultracode === undefined || agent === undefined) {
    return null;
  }
  return { command, model, effort, permissionMode, fastMode, ultracode, agent };
}

function isRunTarget(value: unknown): value is RunTarget {
  if (!isStoredRecord(value)) return false;
  const texts = [value.hiveId, value.hiveName, value.projectId, value.projectName, value.extra];
  return texts.every(isText) && isOptionalText(value.workspaceId) && chatOptionsOf(value.options) !== null;
}

function isRunProgress(value: unknown): value is RunProgress {
  if (!isStoredRecord(value)) return false;
  if (value.phase === "starting") return true;
  if (value.phase === "notStarted") return isOptionalText(value.chatId) && isText(value.problem);
  if (value.phase !== "started" || !isText(value.chatId)) return false;
  return SECTION_IDS.some((section) => section === value.section);
}

function isFanOutRun(value: unknown): value is FanOutRun {
  return isStoredRecord(value) && isRunTarget(value.target) && isRunProgress(value.progress);
}

function isFanOutGroup(value: unknown): value is FanOutGroup {
  if (!isStoredRecord(value) || !Array.isArray(value.runs)) return false;
  const hasFields = isText(value.id) && isText(value.title) && isText(value.prompt);
  return hasFields && typeof value.createdAt === "number" && value.runs.every(isFanOutRun);
}

export function isFanOutGroupList(value: unknown): value is FanOutGroup[] {
  return Array.isArray(value) && value.every(isFanOutGroup);
}
