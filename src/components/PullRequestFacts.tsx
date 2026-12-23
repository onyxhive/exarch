import type { ChecksSummary } from "../types";
import { cn } from "./ui";

interface ChecksWord {
  label: string;
  dotClass: string;
}

export function checksWordOf(checks: ChecksSummary): ChecksWord | null {
  if (checks.total === 0) return null;
  if (checks.failed > 0) {
    return { label: `${checks.failed} check${checks.failed === 1 ? "" : "s"} failed`, dotClass: "bg-bad" };
  }
  if (checks.pending > 0) return { label: "Checks running", dotClass: "bg-soft" };
  return { label: "Checks passed", dotClass: "bg-good" };
}

export function ChecksFact({ checks }: { checks: ChecksSummary }) {
  const word = checksWordOf(checks);
  if (!word) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", word.dotClass)} />
      {word.label}
    </span>
  );
}

export function ProjectMark({ name }: { name: string }) {
  const initial = name.split(/[-_\s]/).filter(Boolean).pop()?.slice(0, 1) ?? name.slice(0, 1);
  return (
    <span
      aria-hidden
      className="grid size-4.5 shrink-0 place-items-center rounded-md bg-tile text-[11px] leading-none font-semibold text-tile-text"
    >
      {initial.toUpperCase()}
    </span>
  );
}

export function isOpenPullRequest(state: string): boolean {
  return state.toLowerCase() === "open";
}

export function prStateWord(state: string, isDraft: boolean, reviewDecision: string | null): string {
  const normalized = state.toLowerCase();
  if (normalized === "merged") return "Merged";
  if (normalized === "closed") return "Closed";
  if (isDraft) return "Draft";
  if (reviewDecision === "APPROVED") return "Approved";
  if (reviewDecision === "CHANGES_REQUESTED") return "Changes requested";
  return "In review";
}
