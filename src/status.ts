import type { Task, TaskStatus } from "./types";

export interface StatusGroup {
  id: string;
  title: string;
  statuses: TaskStatus[];
}

export const STATUS_GROUPS: StatusGroup[] = [
  { id: "waiting", title: "Needs you", statuses: ["permission", "question", "failed", "review"] },
  { id: "running", title: "Running", statuses: ["running"] },
  { id: "done", title: "Done", statuses: ["done"] },
];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  permission: "Needs permission",
  question: "Asked you",
  review: "Ready for review",
  running: "Running",
  failed: "Failed",
  done: "Done",
};

export const STATUS_WORD: Record<TaskStatus, string> = {
  permission: "Approve",
  question: "Answer",
  failed: "Failed",
  review: "Review",
  running: "Running",
  done: "Done",
};

const WAITING_RANK: Partial<Record<TaskStatus, number>> = { permission: 0, question: 0, failed: 1, review: 2 };
const BLOCKED_STATUSES: TaskStatus[] = ["permission", "question"];
const SETTLEABLE_STATUSES: TaskStatus[] = ["review", "failed"];
const TURN_ACTIVE_STATUSES: TaskStatus[] = ["running", "permission", "question"];
const LATEST_MESSAGE_FIRST_GROUP_IDS = new Set(["waiting", "running"]);

export function isWaiting(status: TaskStatus): boolean {
  return status in WAITING_RANK;
}

export function isBlocked(status: TaskStatus): boolean {
  return BLOCKED_STATUSES.includes(status);
}

export function canSettle(status: TaskStatus): boolean {
  return SETTLEABLE_STATUSES.includes(status);
}

export function isTurnActiveStatus(status: TaskStatus): boolean {
  return TURN_ACTIVE_STATUSES.includes(status);
}

function byLatestUserMessage(first: Task, second: Task): number {
  return second.lastUserMessageAt - first.lastUserMessageAt;
}

function byWaitingRank(first: Task, second: Task): number {
  return (WAITING_RANK[first.status] ?? 0) - (WAITING_RANK[second.status] ?? 0);
}

export function tasksInGroup(tasks: Task[], group: StatusGroup): Task[] {
  const members = tasks.filter((task) => group.statuses.includes(task.status));
  if (LATEST_MESSAGE_FIRST_GROUP_IDS.has(group.id)) members.sort(byLatestUserMessage);
  if (group.id === "waiting") members.sort(byWaitingRank);
  return members;
}

export function statusSectionsOf(tasks: Task[]): { group: StatusGroup; tasks: Task[] }[] {
  return STATUS_GROUPS.map((group) => ({ group, tasks: tasksInGroup(tasks, group) })).filter(
    (section) => section.tasks.length > 0,
  );
}

export function waitingTasksOf(tasks: Task[]): Task[] {
  return tasksInGroup(tasks, STATUS_GROUPS[0]);
}

export function nextWaitingTask(here: Task[], elsewhere: Task[], currentId: string | null): Task | null {
  const index = here.findIndex((task) => task.id === currentId);
  if (index >= 0 && here.length > 1) return here[(index + 1) % here.length];
  if (index < 0 && here.length > 0) return here[0];
  const waitingElsewhere = waitingTasksOf(elsewhere);
  return waitingElsewhere.find((task) => isBlocked(task.status)) ?? waitingElsewhere[0] ?? null;
}

export function taskLabel(task: Task): string {
  const commandName = task.command.replace(/^claude-/, "");
  return [commandName, task.model.toLowerCase(), task.effort].join(" · ");
}

export interface StatusTone {
  textClass: string;
  dotClass: string;
  isPulsing: boolean;
}

export const STATUS_TONE: Record<TaskStatus, StatusTone> = {
  permission: { textClass: "text-approval", dotClass: "bg-approval-dot", isPulsing: false },
  question: { textClass: "text-input-request", dotClass: "bg-input-request-dot", isPulsing: false },
  review: { textClass: "text-primary", dotClass: "bg-primary", isPulsing: false },
  running: { textClass: "text-working", dotClass: "bg-working-dot", isPulsing: true },
  failed: { textClass: "text-failed", dotClass: "bg-failed-dot", isPulsing: false },
  done: { textClass: "text-muted-foreground", dotClass: "bg-muted-foreground/50", isPulsing: false },
};
