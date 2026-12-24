import { useCallback, useRef, useState, type ReactNode } from "react";
import { Bot, Check, ChevronDown, SquareTerminal, X } from "lucide-react";
import type { RunningShell, SubagentStatus } from "../types";
import { Markdown } from "./Markdown";
import { useShortPaths } from "./projectPaths";
import { elapsedSeconds } from "./SubagentRow";
import { cn, FOCUS_RING } from "./ui";
import { useDismiss } from "./useDismiss";
import { useNow } from "./useNow";
import { subagentTitle, type SubagentEntry } from "./useSubagentEntries";
import { StepRow, stepActivity } from "./WorkLog";
import { formatDuration } from "./WorkingRow";

const MS_PER_SECOND = 1000;
const IDLE_ACTIVITY = "Thinking";
const NEEDS_APPROVAL_ACTIVITY = "Needs your OK";
const ICON_STROKE = 1.7;
const CUE_STROKE = 2.4;

const ROW = cn(
  "flex h-8.5 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left text-[13px] text-text",
  "[&>svg:first-child]:size-4 [&>svg:first-child]:shrink-0 [&>svg:first-child]:text-soft",
);
const ROW_TITLE = "max-w-[45%] min-w-0 shrink truncate font-medium";
const ROW_NOW = "min-w-0 flex-1 truncate text-[12.5px] text-soft";
const ROW_TIME = "min-w-[38px] shrink-0 text-right text-[12.5px] text-soft tabular-nums";

const STATUS_WORDS: Record<SubagentStatus, string> = {
  running: "Working",
  completed: "Finished",
  failed: "Failed",
};

interface ActivityTrayProps {
  agents: SubagentEntry[];
  shells: RunningShell[];
  isVisible: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
}

function agentActivity(agent: SubagentEntry): string {
  if (agent.status === "failed") return STATUS_WORDS.failed;
  if (agent.status === "completed") return STATUS_WORDS.completed;
  if (agent.needsApproval) return NEEDS_APPROVAL_ACTIVITY;
  const lastStep = agent.steps.at(-1);
  return lastStep ? stepActivity(lastStep) : IDLE_ACTIVITY;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function summaryParts(agents: SubagentEntry[], shells: RunningShell[]): ReactNode[] {
  const working = agents.filter((agent) => agent.status === "running").length;
  const failed = agents.filter((agent) => agent.status === "failed").length;
  const done = agents.length - working - failed;
  const parts: ReactNode[] = [];
  if (working > 0) parts.push(`${working} working`);
  if (done > 0) parts.push(`${done} done`);
  if (failed > 0) parts.push(<span className="text-bad">{failed} failed</span>);
  if (shells.length > 0) parts.push(plural(shells.length, "command"));
  return parts;
}

function StatusCue({ status }: { status: SubagentStatus }) {
  if (status === "running") return <span aria-hidden="true" className="spinner-ring" />;
  if (status === "failed") return <X aria-label="Failed" strokeWidth={CUE_STROKE} className="size-[13px] shrink-0 text-bad" />;
  return <Check aria-label="Done" strokeWidth={CUE_STROKE} className="size-[13px] shrink-0 text-soft" />;
}

function useAgentSeconds(agent: SubagentEntry): number | null {
  const now = useNow(agent.status === "running");
  return elapsedSeconds(agent, now);
}

function AgentElapsedTime({ agent, className }: { agent: SubagentEntry; className?: string }) {
  const seconds = useAgentSeconds(agent);
  return <span className={className}>{seconds === null ? "" : formatDuration(seconds)}</span>;
}

interface AgentLineProps {
  agent: SubagentEntry;
  isOpen: boolean;
  onToggle: () => void;
}

function AgentLine({ agent, isOpen, onToggle }: AgentLineProps) {
  const shortPaths = useShortPaths();
  const isQuiet = agent.status !== "running";
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={onToggle}
        className={cn(ROW, "cursor-pointer transition-colors duration-100 hover:bg-hover aria-expanded:bg-hover", FOCUS_RING)}
      >
        <Bot aria-hidden strokeWidth={ICON_STROKE} />
        <span className={cn(ROW_TITLE, isQuiet ? "text-soft" : "text-bright")}>{subagentTitle(agent)}</span>
        <span className={cn(ROW_NOW, agent.status === "failed" && "text-bad")}>{shortPaths(agentActivity(agent))}</span>
        <StatusCue status={agent.status} />
        <AgentElapsedTime agent={agent} className={ROW_TIME} />
      </button>
    </li>
  );
}

function ShellLine({ shell }: { shell: RunningShell }) {
  const now = useNow(true);
  const seconds = Math.max(0, Math.floor((now - shell.startedAt) / MS_PER_SECOND));
  return (
    <li className={ROW}>
      <SquareTerminal aria-hidden strokeWidth={ICON_STROKE} />
      <span className={cn(ROW_TITLE, "text-bright")}>{shell.description || shell.command}</span>
      <code className={cn(ROW_NOW, "font-mono text-xs")} title={shell.command}>
        {shell.description && shell.command}
      </code>
      {shell.isBackground && <span className="shrink-0 text-xs text-soft">In background</span>}
      <span aria-hidden="true" className="spinner-ring" />
      <span className={ROW_TIME}>{formatDuration(seconds)}</span>
    </li>
  );
}

type PopoverPlacement = "above" | "below";

const POPOVER_PLACEMENT: Record<PopoverPlacement, string> = {
  above: "bottom-full left-3 mb-2 origin-bottom-left",
  below: "top-full left-0 mt-1 origin-top-left",
};

function AgentPopover({ agent, placement = "above" }: { agent: SubagentEntry; placement?: PopoverPlacement }) {
  const shortPaths = useShortPaths();
  const seconds = useAgentSeconds(agent);
  const title = subagentTitle(agent);
  return (
    <div
      role="dialog"
      aria-label={title}
      tabIndex={0}
      className={cn(
        "surface-pop absolute z-30 max-h-[min(460px,calc(100dvh-120px))] w-95 max-w-[calc(100%-24px)]",
        "overflow-y-auto overscroll-contain px-3 pt-3.5 pb-3 outline-none",
        POPOVER_PLACEMENT[placement],
        "transition-[opacity,scale] duration-200 ease-fluid starting:scale-94 starting:opacity-0",
      )}
    >
      <h2 className="px-1 text-[14.5px] leading-5 font-semibold text-bright">{title}</h2>
      <p className="px-1 text-[12.5px] text-soft">
        {STATUS_WORDS[agent.status]}
        {seconds !== null && <span className="tabular-nums">, {formatDuration(seconds)}</span>}
      </p>
      {agent.steps.length > 0 && (
        <ul className="mt-1.5 px-1 pt-2 pb-1">
          {agent.steps.map((step) => (
            <li key={step.id}>
              <StepRow step={step} isLive={false} />
            </li>
          ))}
        </ul>
      )}
      {agent.status === "running" && (
        <p className="px-1 pt-1.5 text-[13px] text-soft">{shortPaths(agentActivity(agent))}</p>
      )}
      {agent.status !== "running" && agent.summary && (
        <Markdown source={agent.summary} className="feed-prose feed-prose-small px-1 pt-1.5" />
      )}
    </div>
  );
}

export function ActivityTray({ agents, shells, isVisible, isOpen, onToggleOpen }: ActivityTrayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [openAgentId, setOpenAgentId] = useState<string | null>(null);
  const closePopover = useCallback(() => setOpenAgentId(null), []);
  const openAgent = isVisible && isOpen ? agents.find((agent) => agent.toolUseId === openAgentId) : undefined;
  useDismiss(rootRef, openAgent !== undefined, closePopover);
  const running = agents.filter((agent) => agent.status === "running");
  const settled = agents.filter((agent) => agent.status !== "running");
  const parts = summaryParts(agents, shells);
  const HeaderIcon = agents.length > 0 ? Bot : SquareTerminal;

  function agentLine(agent: SubagentEntry) {
    const isAgentOpen = agent.toolUseId === openAgent?.toolUseId;
    return (
      <AgentLine
        key={agent.toolUseId}
        agent={agent}
        isOpen={isAgentOpen}
        onToggle={() => setOpenAgentId(isAgentOpen ? null : agent.toolUseId)}
      />
    );
  }

  return (
    <div ref={rootRef} className="relative mx-auto w-full max-w-(--chat-content-max-width)">
      {openAgent && <AgentPopover agent={openAgent} />}
      <div
        inert={!isVisible}
        className={cn(
          "grid transition-[grid-template-rows,margin-bottom,opacity] motion-spring",
          isVisible ? "-mb-5 grid-rows-[1fr] opacity-100" : "mb-0 grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden px-3">
          <section
            aria-label="Running work"
            className="rounded-t-[18px] bg-tray px-1.5 pt-1 pb-6 shadow-[inset_0_0_0_1px_var(--line-2)]"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={onToggleOpen}
              className={cn(
                "flex h-8 w-full min-w-0 cursor-pointer items-center gap-[9px] rounded-xl px-2 text-left text-[13px]",
                "font-medium text-text transition-colors duration-100 hover:bg-hover",
                FOCUS_RING,
              )}
            >
              <HeaderIcon aria-hidden strokeWidth={ICON_STROKE} className="size-4 shrink-0 text-soft" />
              <span className="min-w-0 truncate">
                <span className="sr-only">Running work: </span>
                {parts.map((part, index) => (
                  <span key={index}>
                    {index > 0 && (
                      <span aria-hidden="true" className="text-dim">
                        {" · "}
                      </span>
                    )}
                    {part}
                  </span>
                ))}
              </span>
              <ChevronDown
                aria-hidden
                strokeWidth={2}
                className={cn(
                  "ms-auto size-[15px] shrink-0 text-soft transition-transform duration-200 ease-fluid",
                  !isOpen && "-rotate-90",
                )}
              />
            </button>
            <div
              inert={!isOpen}
              className={cn(
                "grid transition-[grid-template-rows,opacity] motion-spring",
                isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <ul className="max-h-[170px] overflow-y-auto overscroll-contain pb-0.5">
                  {running.map(agentLine)}
                  {shells.map((shell) => (
                    <ShellLine key={shell.toolUseId} shell={shell} />
                  ))}
                  {settled.map(agentLine)}
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export function TurnAgents({ agents }: { agents: SubagentEntry[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [openAgentId, setOpenAgentId] = useState<string | null>(null);
  const closePopover = useCallback(() => setOpenAgentId(null), []);
  const openAgent = agents.find((agent) => agent.toolUseId === openAgentId);
  useDismiss(rootRef, openAgent !== undefined, closePopover);
  return (
    <div ref={rootRef} className="relative">
      <ul aria-label="Agents">
        {agents.map((agent) => {
          const isAgentOpen = agent.toolUseId === openAgent?.toolUseId;
          return (
            <AgentLine
              key={agent.toolUseId}
              agent={agent}
              isOpen={isAgentOpen}
              onToggle={() => setOpenAgentId(isAgentOpen ? null : agent.toolUseId)}
            />
          );
        })}
      </ul>
      {openAgent && <AgentPopover agent={openAgent} placement="below" />}
    </div>
  );
}
