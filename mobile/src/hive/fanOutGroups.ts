import { useSyncExternalStore } from "react";
import type { TaskStatus } from "@desktop/types";
import { cacheKeyOf, clientFor } from "./connections";
import { readCached, writeCached } from "./deviceCache";
import {
  isFanOutGroupList,
  restoredGroup,
  startRun,
  withChatState,
  withGroupRemembered,
  withoutGroup,
  withRetryStarting,
  withRunProgress,
  type FanOutGroup,
  type FanOutRun,
  type RunProgress,
} from "./fanOut";
import { newSessionPicksKey } from "./newSessionPicks";
import { whenOnline } from "./onlineWait";
import { savedHives } from "./savedHives";

const GROUPS_KEY = "v1:fan-out-groups";
const RECONNECT_WAIT_MS = 10_000;
const REMOVED_PROBLEM = "This machine was removed from the phone";
const listeners = new Set<() => void>();

let groups: FanOutGroup[] = (readCached(GROUPS_KEY, isFanOutGroupList) ?? []).map(restoredGroup);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function groupById(groupId: string): FanOutGroup | null {
  return groups.find((group) => group.id === groupId) ?? null;
}

function replaceGroups(next: FanOutGroup[]): void {
  groups = next;
  writeCached(GROUPS_KEY, JSON.stringify(groups));
  listeners.forEach((listener) => listener());
}

function remember(group: FanOutGroup): void {
  replaceGroups(withGroupRemembered(groups, group));
}

function update(groupId: string, change: (group: FanOutGroup) => FanOutGroup): void {
  const current = groupById(groupId);
  if (!current) return;
  const changed = change(current);
  if (changed !== current) remember(changed);
}

function rememberPicks(cacheKey: string, run: FanOutRun): void {
  const { workspaceId, projectId, options } = run.target;
  writeCached(newSessionPicksKey(cacheKey), JSON.stringify({ workspaceId, projectId, options }));
}

async function progressOf(group: FanOutGroup, run: FanOutRun): Promise<RunProgress> {
  const hive = savedHives().find((saved) => saved.id === run.target.hiveId);
  if (!hive) return { phase: "notStarted", chatId: null, problem: REMOVED_PROBLEM };
  const client = clientFor(hive);
  if (!(await whenOnline(client, RECONNECT_WAIT_MS))) {
    return { phase: "notStarted", chatId: null, problem: `${hive.name} is not connected` };
  }
  const progress = await startRun(client, group, run);
  if (progress.phase === "started") rememberPicks(cacheKeyOf(client), run);
  return progress;
}

async function startOn(groupId: string, hiveId: string): Promise<void> {
  const group = groupById(groupId);
  const run = group?.runs.find((candidate) => candidate.target.hiveId === hiveId);
  if (!group || run?.progress.phase !== "starting") return;
  const progress = await progressOf(group, run);
  update(groupId, (current) => withRunProgress(current, hiveId, progress));
}

export function useFanOutGroups(): FanOutGroup[] {
  return useSyncExternalStore(subscribe, () => groups);
}

export function useFanOutGroup(groupId: string): FanOutGroup | null {
  return useSyncExternalStore(subscribe, () => groupById(groupId));
}

export function newGroupId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function launchGroup(group: FanOutGroup): void {
  remember(group);
  group.runs.forEach((run) => void startOn(group.id, run.target.hiveId));
}

export function retryRun(groupId: string, hiveId: string): void {
  update(groupId, (group) => withRetryStarting(group, hiveId));
  void startOn(groupId, hiveId);
}

export function noteChatState(groupId: string, hiveId: string, state: TaskStatus): void {
  update(groupId, (group) => withChatState(group, hiveId, state));
}

export function forgetGroup(groupId: string): void {
  replaceGroups(withoutGroup(groups, groupId));
}
