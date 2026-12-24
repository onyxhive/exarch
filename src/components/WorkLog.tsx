import { useMemo, useState, type ReactNode } from "react";
import {
  Bot,
  ChevronRight,
  Eye,
  FilePlus,
  FolderTree,
  Globe,
  ListTodo,
  Search,
  SquarePen,
  SquareTerminal,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { fileEditsOf } from "../editDiff";
import type { PermissionDecision, Step } from "../types";
import { EditedFiles } from "./EditDiffs";
import { useShortPaths } from "./projectPaths";
import { cn, FOCUS_RING } from "./ui";
import { formatDuration } from "./WorkingRow";

const VERB_ICONS: Record<string, LucideIcon> = {
  Ran: SquareTerminal,
  Read: Eye,
  Edited: SquarePen,
  Wrote: FilePlus,
  Searched: Search,
  Listed: FolderTree,
  Fetched: Globe,
  "Searched the web for": Globe,
  Started: Bot,
  Updated: ListTodo,
};

const PRESENT_VERBS: Record<string, string> = {
  Ran: "Running",
  Read: "Reading",
  Edited: "Editing",
  Wrote: "Writing",
  Searched: "Searching for",
  Listed: "Listing",
  Fetched: "Fetching",
  "Searched the web for": "Searching the web for",
  Updated: "Updating",
  Started: "Starting",
};

export function stepActivity(step: Step): string {
  if (step.description) return step.description;
  return `${PRESENT_VERBS[step.verb] ?? step.verb} ${step.detail}`;
}

function verbIcon(verb: string): LucideIcon {
  return VERB_ICONS[verb] ?? Wrench;
}

const DECISION_BADGES: Record<PermissionDecision, string> = {
  once: "Allowed once",
  always: "Allowed for this task",
  deny: "Declined",
};

export function StepRow({ step, isLive }: { step: Step; isLive: boolean }) {
  const Icon = verbIcon(step.verb);
  const shortPaths = useShortPaths();
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-[9px] text-[13.5px] leading-[19px] text-soft">
      <Icon aria-hidden strokeWidth={1.7} className={cn("size-4 shrink-0", step.isFailed && "text-bad")} />
      <span className={cn("min-w-0 flex-1 truncate", isLive && "live-tool-shine")}>
        {step.verb} <span className="font-mono text-[0.92em] text-text">{shortPaths(step.detail)}</span>
      </span>
      {step.decision && (
        <span className={cn("shrink-0 text-xs", step.decision === "deny" ? "text-bad" : "text-dim")}>
          {DECISION_BADGES[step.decision]}
        </span>
      )}
      {step.isFailed && <X aria-label="Failed" strokeWidth={2.4} className="size-3.5 shrink-0 text-bad" />}
    </div>
  );
}

type ToolAction = readonly [verb: string, singular: string, plural: string];

const COMMAND: ToolAction = ["Ran", "command", "commands"];
const READ: ToolAction = ["Read", "file", "files"];
const CHANGE: ToolAction = ["Changed", "file", "files"];
const CODE_SEARCH: ToolAction = ["Searched code", "time", "times"];
const WEB_SEARCH: ToolAction = ["Searched the web", "time", "times"];
const OTHER_TOOL: ToolAction = ["Used", "tool", "tools"];

const VERB_ACTIONS: Record<string, ToolAction> = {
  Ran: COMMAND,
  Read: READ,
  Edited: CHANGE,
  Wrote: CHANGE,
  Searched: CODE_SEARCH,
  Fetched: WEB_SEARCH,
  "Searched the web for": WEB_SEARCH,
};

function actionLabel([verb, singular, plural]: ToolAction, count: number): string {
  return `${verb} ${count} ${count === 1 ? singular : plural}`;
}

function joinSentence(labels: string[]): string {
  const lowered = labels.map((label, index) => (index === 0 ? label : label[0].toLowerCase() + label.slice(1)));
  if (lowered.length < 3) return lowered.join(" and ");
  return `${lowered.slice(0, -1).join(", ")}, and ${lowered.at(-1)}`;
}

export function summarizeSteps(steps: Step[]): string {
  const counts = new Map<ToolAction, number>();
  for (const step of steps) {
    const action = VERB_ACTIONS[step.verb] ?? OTHER_TOOL;
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  return joinSentence([...counts].map(([action, count]) => actionLabel(action, count)));
}

interface WorkGroupProps {
  steps: Step[];
  workedSeconds: number | null;
  liveStepId: string | null;
  agents?: ReactNode;
}

export function WorkGroup({ steps, workedSeconds, liveStepId, agents }: WorkGroupProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const editedFiles = useMemo(() => fileEditsOf(steps), [steps]);
  const label = workedSeconds === null ? summarizeSteps(steps) : `Worked for ${formatDuration(workedSeconds)}`;

  return (
    <div className="pb-1">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        className={cn(
          "flex h-8.5 w-full min-w-0 cursor-pointer items-center gap-1.5 text-left text-[13.5px] text-soft shadow-[0_1px_0_var(--line-2)]",
          "transition-colors duration-150 hover:text-bright",
          FOCUS_RING,
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronRight
          aria-hidden
          strokeWidth={2}
          className={cn("size-[15px] shrink-0 transition-transform duration-200 ease-fluid", isExpanded && "rotate-90")}
        />
      </button>
      {isExpanded && (
        <ul className="pt-2 pb-1">
          {steps.map((step) => (
            <li key={step.id}>
              <StepRow step={step} isLive={step.id === liveStepId} />
            </li>
          ))}
        </ul>
      )}
      {isExpanded && agents}
      <EditedFiles files={editedFiles} />
    </div>
  );
}
