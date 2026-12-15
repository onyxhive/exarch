import type { UsageReport } from "@desktop/planUsage";
import type { SpendWindow, UsageCosts } from "@desktop/usageCosts";

const OLD_AFTER_MS = 10 * 60_000;
const WINDOWS: readonly SpendWindow[] = ["today", "week", "month"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasSpend(value: unknown): boolean {
  if (!isRecord(value) || typeof value.command !== "string") return false;
  return WINDOWS.every((window) => {
    const spend = value[window];
    return isRecord(spend) && typeof spend.costUsd === "number";
  });
}

function isLimit(value: unknown): boolean {
  return value === null || (isRecord(value) && typeof value.utilization === "number");
}

export function isUsageCosts(value: unknown): value is UsageCosts {
  if (!isRecord(value) || typeof value.generatedAt !== "number") return false;
  const { accounts, topChats, unpricedModels } = value;
  if (!Array.isArray(accounts) || !Array.isArray(topChats) || !Array.isArray(unpricedModels)) return false;
  return accounts.every(hasSpend) && topChats.every(hasSpend);
}

export function isUsageReport(value: unknown): value is UsageReport {
  if (!isRecord(value) || typeof value.updatedAt !== "number" || !isRecord(value.usage)) return false;
  const { hasPlanLimits, session, week, modelWeeks } = value.usage;
  return typeof hasPlanLimits === "boolean" && isLimit(session) && isLimit(week) && Array.isArray(modelWeeks);
}

export function isOldReading(checkedAt: number, now: number): boolean {
  return now - checkedAt > OLD_AFTER_MS;
}

export function checkedLabel(checkedAt: number, now: number): string {
  const checked = new Date(checkedAt);
  const time = checked.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (checked.toDateString() === new Date(now).toDateString()) return `Checked ${time}.`;
  return `Checked ${checked.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}.`;
}

export function ageNote(checkedAt: number, now: number, hasFailed: boolean): string | null {
  return hasFailed || isOldReading(checkedAt, now) ? checkedLabel(checkedAt, now) : null;
}
