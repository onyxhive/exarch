import type { ChatFeed } from "@desktop/feed";
import type { FeedItem, Step } from "@desktop/types";
import { presentStep } from "./words.ts";

const WRITING = "Writing";
const THINKING = "Thinking";

function isWriting(items: readonly FeedItem[]): boolean {
  const last = items.at(-1);
  return last?.kind === "agent" && !last.isFinal;
}

function runningStep(feed: Pick<ChatFeed, "items" | "runningTools">): Step | null {
  const group = feed.items.findLast((item) => item.kind === "steps");
  if (group?.kind !== "steps") return null;
  return group.steps.findLast((step) => !step.isNested && feed.runningTools[step.id] !== undefined) ?? null;
}

function stepLabel(step: Step): string {
  return step.verb === "Ran" && step.description ? step.description : presentStep(step);
}

export function workingLabel(feed: Pick<ChatFeed, "items" | "runningTools">, waiting: string | null): string {
  if (isWriting(feed.items)) return WRITING;
  const step = runningStep(feed);
  if (step) return stepLabel(step);
  return waiting ?? THINKING;
}
