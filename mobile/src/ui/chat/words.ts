import type { Step } from "@desktop/types";
import type { IconName } from "../Icon";

interface StepWords {
  readonly icon: IconName;
  readonly past: string;
  readonly present: string;
}

const STEP_WORDS: Readonly<Record<string, StepWords>> = {
  Ran: { icon: "terminal", past: "Ran", present: "Running" },
  Read: { icon: "file", past: "Read", present: "Reading" },
  Edited: { icon: "pencil", past: "Edited", present: "Editing" },
  Wrote: { icon: "pencil", past: "Wrote", present: "Writing" },
  Searched: { icon: "search", past: "Searched for", present: "Searching for" },
  Listed: { icon: "folder", past: "Listed", present: "Listing" },
  Fetched: { icon: "search", past: "Opened", present: "Opening" },
  "Searched the web for": { icon: "search", past: "Searched the web for", present: "Searching the web for" },
  Started: { icon: "play", past: "Started", present: "Starting" },
  Updated: { icon: "steps", past: "Updated", present: "Updating" },
  Used: { icon: "tune", past: "Used", present: "Using" },
};

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MS_PER_SECOND = 1000;
const NO_COUNT = 0;

export function stepWords(verb: string): StepWords {
  return STEP_WORDS[verb] ?? { icon: "tune", past: verb, present: verb };
}

export function presentStep(step: Pick<Step, "verb" | "detail">): string {
  return `${stepWords(step.verb).present} ${step.detail}`.trim();
}

export function presentTool(tool: string): string {
  const verb = Object.keys(STEP_WORDS)
    .filter((known) => tool.startsWith(`${known} `))
    .sort((left, right) => right.length - left.length)[0];
  return verb ? presentStep({ verb, detail: tool.slice(verb.length + 1) }) : tool;
}

export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function foldLabel(stepCount: number, fileCount: number, failedCount: number): string {
  return [
    counted(stepCount, "step"),
    fileCount > NO_COUNT && counted(fileCount, "file"),
    failedCount > NO_COUNT && `${failedCount} failed`,
  ]
    .filter(Boolean)
    .join(", ");
}

export function elapsedWords(elapsedMs: number): string {
  const seconds = Math.max(0, Math.floor(elapsedMs / MS_PER_SECOND));
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes === 0) return `${seconds}s`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours === 0) return `${minutes}m ${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}s`;
  return `${hours}h ${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}m`;
}
