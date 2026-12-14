import type { ChatOptions } from "./api";

export const SCHEDULES_UPDATED = "schedules-updated";
export const MAX_SCHEDULE_NAME_LENGTH = 80;
export const MAX_SCHEDULE_PROMPT_LENGTH = 20_000;

export type RepeatUnit = "minutes" | "hours";
export type ScheduleDay = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type RunOutcome = "started" | "skipped" | "failed";

export type ScheduleTiming =
  | { kind: "every"; amount: number; unit: RepeatUnit }
  | { kind: "daily"; time: string }
  | { kind: "weekly"; days: ScheduleDay[]; time: string }
  | { kind: "once"; at: string };

export type TimingKind = ScheduleTiming["kind"];

export interface ScheduleRun {
  at: number;
  outcome: RunOutcome;
  chatId: string | null;
  detail: string | null;
}

export interface ScheduleDraft {
  name: string;
  enabled: boolean;
  timing: ScheduleTiming;
  projectId: string;
  options: ChatOptions;
  prompt: string;
  skipIfRunning: boolean;
}

export interface Schedule extends ScheduleDraft {
  id: string;
  workspaceId: string;
  nextRunAt: number | null;
  lastRun: ScheduleRun | null;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduleForm {
  name: string;
  enabled: boolean;
  kind: TimingKind;
  amount: string;
  unit: RepeatUnit;
  time: string;
  days: ScheduleDay[];
  onceAt: string;
  prompt: string;
  skipIfRunning: boolean;
}

export const SCHEDULE_DAYS: ScheduleDay[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WORK_DAYS: ScheduleDay[] = ["mon", "tue", "wed", "thu", "fri"];
export const DAY_LABELS: Record<ScheduleDay, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};
export const TIMING_KIND_LABELS: Record<TimingKind, string> = {
  every: "Repeat",
  daily: "Daily",
  weekly: "Weekly",
  once: "Once",
};
export const TIMING_KINDS: TimingKind[] = ["every", "daily", "weekly", "once"];
export const REPEAT_UNITS: RepeatUnit[] = ["minutes", "hours"];

const REPEAT_LIMITS: Record<RepeatUnit, { low: number; high: number }> = {
  minutes: { low: 5, high: 1440 },
  hours: { low: 1, high: 168 },
};
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MOMENT = /^(\d{4}-\d{2}-\d{2})[T ](([01]\d|2[0-3]):[0-5]\d)$/;
const DEFAULT_TIME = "09:00";
const DEFAULT_AMOUNT = "1";
const DAY_MS = 86_400_000;
const WEEK_DAYS_AHEAD = 6;
const JS_DAY_ORDER: ScheduleDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const NEW_SCHEDULE_FORM: ScheduleForm = {
  name: "",
  enabled: true,
  kind: "daily",
  amount: DEFAULT_AMOUNT,
  unit: "hours",
  time: DEFAULT_TIME,
  days: WORK_DAYS,
  onceAt: "",
  prompt: "",
  skipIfRunning: true,
};

function padded(value: number): string {
  return String(value).padStart(2, "0");
}

function clockOf(date: Date): string {
  return `${padded(date.getHours())}:${padded(date.getMinutes())}`;
}

function sameSet(left: ScheduleDay[], right: ScheduleDay[]): boolean {
  return left.length === right.length && right.every((day) => left.includes(day));
}

export function formOf(schedule: Schedule): ScheduleForm {
  const base = { ...NEW_SCHEDULE_FORM, name: schedule.name, enabled: schedule.enabled, prompt: schedule.prompt };
  const form = { ...base, skipIfRunning: schedule.skipIfRunning, kind: schedule.timing.kind };
  const timing = schedule.timing;
  switch (timing.kind) {
    case "every":
      return { ...form, amount: String(timing.amount), unit: timing.unit };
    case "daily":
      return { ...form, time: timing.time };
    case "weekly":
      return { ...form, days: timing.days, time: timing.time };
    case "once":
      return { ...form, onceAt: timing.at.replace("T", " ") };
  }
}

export function orderedDays(days: ScheduleDay[]): ScheduleDay[] {
  return SCHEDULE_DAYS.filter((day) => days.includes(day));
}

export function toggledDay(days: ScheduleDay[], day: ScheduleDay): ScheduleDay[] {
  return days.includes(day) ? days.filter((kept) => kept !== day) : orderedDays([...days, day]);
}

function repeatProblem(form: ScheduleForm): string | null {
  const { low, high } = REPEAT_LIMITS[form.unit];
  const amount = Number(form.amount);
  const isInRange = /^\d+$/.test(form.amount.trim()) && amount >= low && amount <= high;
  return isInRange ? null : `Repeat every ${low} to ${high} ${form.unit}`;
}

function timingProblem(form: ScheduleForm): string | null {
  switch (form.kind) {
    case "every":
      return repeatProblem(form);
    case "daily":
      return CLOCK_TIME.test(form.time.trim()) ? null : "Time must be HH:MM, like 09:30";
    case "weekly":
      if (form.days.length === 0) return "Pick at least one day";
      return CLOCK_TIME.test(form.time.trim()) ? null : "Time must be HH:MM, like 09:30";
    case "once":
      return MOMENT.test(form.onceAt.trim()) ? null : "Date and time must look like 2026-12-31 09:30";
  }
}

export function formProblem(form: ScheduleForm): string | null {
  const name = form.name.trim();
  if (!name) return "Give the schedule a name";
  if (name.length > MAX_SCHEDULE_NAME_LENGTH) return `Names hold at most ${MAX_SCHEDULE_NAME_LENGTH} characters`;
  const prompt = form.prompt.trim();
  if (!prompt) return "Write the prompt each run starts with";
  if (prompt.length > MAX_SCHEDULE_PROMPT_LENGTH) {
    return `Prompts hold at most ${MAX_SCHEDULE_PROMPT_LENGTH} characters`;
  }
  return timingProblem(form);
}

export function timingOf(form: ScheduleForm): ScheduleTiming {
  switch (form.kind) {
    case "every":
      return { kind: "every", amount: Number(form.amount), unit: form.unit };
    case "daily":
      return { kind: "daily", time: form.time.trim() };
    case "weekly":
      return { kind: "weekly", days: orderedDays(form.days), time: form.time.trim() };
    case "once":
      return { kind: "once", at: form.onceAt.trim().replace(" ", "T") };
  }
}

export function draftOf(form: ScheduleForm, projectId: string, options: ChatOptions): ScheduleDraft {
  return {
    name: form.name.trim(),
    enabled: form.enabled,
    timing: timingOf(form),
    projectId,
    options,
    prompt: form.prompt.trim(),
    skipIfRunning: form.skipIfRunning,
  };
}

function unitText(amount: number, unit: RepeatUnit): string {
  const singular = unit === "minutes" ? "minute" : "hour";
  return amount === 1 ? singular : unit;
}

function daysText(days: ScheduleDay[]): string {
  if (sameSet(days, SCHEDULE_DAYS)) return "Every day";
  if (sameSet(days, WORK_DAYS)) return "Weekdays";
  return orderedDays(days)
    .map((day) => DAY_LABELS[day])
    .join(", ");
}

export function describeTiming(timing: ScheduleTiming): string {
  switch (timing.kind) {
    case "every":
      return `Every ${timing.amount === 1 ? "" : `${timing.amount} `}${unitText(timing.amount, timing.unit)}`;
    case "daily":
      return `Daily at ${timing.time}`;
    case "weekly":
      return `${daysText(timing.days)} at ${timing.time}`;
    case "once":
      return `Once on ${timing.at.replace("T", " at ")}`;
  }
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function describeMoment(at: number, now: number): string {
  const moment = new Date(at);
  const daysAhead = Math.round((startOfDay(moment) - startOfDay(new Date(now))) / DAY_MS);
  const clock = clockOf(moment);
  if (daysAhead === 0) return `Today ${clock}`;
  if (daysAhead === 1) return `Tomorrow ${clock}`;
  if (daysAhead === -1) return `Yesterday ${clock}`;
  if (daysAhead > 1 && daysAhead <= WEEK_DAYS_AHEAD) return `${DAY_LABELS[JS_DAY_ORDER[moment.getDay()]]} ${clock}`;
  return `${moment.getDate()} ${MONTH_LABELS[moment.getMonth()]} ${clock}`;
}

export function describeNextRun(schedule: Schedule, now: number): string {
  if (!schedule.enabled) return "Off";
  if (schedule.nextRunAt === null) return "Not planned";
  return `Next ${describeMoment(schedule.nextRunAt, now)}`;
}

export function describeLastRun(run: ScheduleRun, now: number): string {
  const when = describeMoment(run.at, now);
  switch (run.outcome) {
    case "started":
      return `Last run ${when}`;
    case "skipped":
      return `Skipped ${when}: the previous run was still going`;
    case "failed":
      return `Failed ${when}${run.detail ? `: ${run.detail}` : ""}`;
  }
}

function upcomingRank(schedule: Schedule): number {
  return schedule.enabled && schedule.nextRunAt !== null ? schedule.nextRunAt : Infinity;
}

export function upcomingFirst(schedules: Schedule[]): Schedule[] {
  return [...schedules].sort(
    (left, right) => upcomingRank(left) - upcomingRank(right) || left.name.localeCompare(right.name),
  );
}
