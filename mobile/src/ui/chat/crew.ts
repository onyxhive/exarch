import type { FeedItem, SubagentStatus } from "@desktop/types";
import type { ChatAgent } from "@/hive/chatAgents";
import { counted, presentStep, presentTool } from "./words.ts";

export type AgentState = "approval" | "running" | "failed" | "stopped" | "finished";

export interface CrewMate {
  readonly agent: ChatAgent;
  readonly state: AgentState;
}

export interface SummaryPart {
  readonly text: string;
  readonly tone: "bright" | "soft" | "bad";
}

const ORDER: readonly AgentState[] = ["approval", "running", "failed", "stopped", "finished"];
const BUSY: readonly AgentState[] = ["approval", "running"];
const SETTLED_STATES: Readonly<Record<Exclude<SubagentStatus, "running">, AgentState>> = {
  completed: "finished",
  failed: "failed",
};
const STATE_WORDS: Readonly<Record<AgentState, string>> = {
  approval: "Needs your OK",
  running: "Working",
  failed: "Failed",
  stopped: "Stopped",
  finished: "Finished",
};

type Mates = readonly Pick<CrewMate, "state">[];

export function agentsIn(count: number): string {
  return counted(count, "agent");
}

export function settledState(status: SubagentStatus): AgentState {
  return status === "running" ? "stopped" : SETTLED_STATES[status];
}

export function agentState(agent: Pick<ChatAgent, "status" | "needsApproval">, isTurnActive: boolean): AgentState {
  if (agent.status !== "running" || !isTurnActive) return settledState(agent.status);
  return agent.needsApproval ? "approval" : "running";
}

function countOf(mates: Mates, ...states: readonly AgentState[]): number {
  return mates.filter((mate) => states.includes(mate.state)).length;
}

export function busyCount(mates: Mates): number {
  return countOf(mates, ...BUSY);
}

export function waitingLabel(mates: Mates): string | null {
  const busy = busyCount(mates);
  return busy > 0 ? `Waiting for ${agentsIn(busy)}` : null;
}

export function isBusy(state: AgentState): boolean {
  return BUSY.includes(state);
}

function launchedInLatestTurn(items: readonly FeedItem[]): ReadonlySet<string> {
  const turnStart = items.findLastIndex((item) => item.kind === "user");
  return new Set(items.slice(turnStart + 1).flatMap((item) => (item.kind === "subagent" ? [item.toolUseId] : [])));
}

export function crewOf(agents: readonly ChatAgent[], items: readonly FeedItem[], isTurnActive: boolean): CrewMate[] {
  const latest = launchedInLatestTurn(items);
  const mates = agents
    .map((agent) => ({ agent, state: agentState(agent, isTurnActive) }))
    .filter(({ agent, state }) => latest.has(agent.id) || isBusy(state));
  return ORDER.flatMap((state) => mates.filter((mate) => mate.state === state));
}

export function crewSummary(mates: Mates): SummaryPart[] {
  const running = countOf(mates, "running");
  const waiting = countOf(mates, "approval");
  const done = countOf(mates, "finished", "stopped");
  const failed = countOf(mates, "failed");
  const parts: (SummaryPart | null)[] = [
    running > 0 ? { text: `${agentsIn(running)} working`, tone: "bright" } : null,
    waiting > 0 ? { text: `${running > 0 ? waiting : agentsIn(waiting)} waiting`, tone: "bright" } : null,
    done > 0 ? { text: `${done} done`, tone: "soft" } : null,
    failed > 0 ? { text: `${failed} failed`, tone: "bad" } : null,
  ];
  return parts.filter((part) => part !== null);
}

export function crewEnded(mates: Mates): string {
  const finished = countOf(mates, "finished");
  const others = (["failed", "stopped"] as const).filter((state) => countOf(mates, state) > 0);
  const counts = others.map((state) => `${countOf(mates, state)} ${state}`);
  if (finished > 0) return [`${agentsIn(finished)} finished`, ...counts].join(", ");
  return `${agentsIn(mates.length)} ${others.length > 1 ? "ended" : others[0]}`;
}

export function doingNow({ agent, state }: CrewMate): string {
  if (state !== "running") return STATE_WORDS[state];
  const step = agent.steps.at(-1);
  if (step) return presentStep(step);
  return agent.lastTool ? presentTool(agent.lastTool) : STATE_WORDS.running;
}

export function stateLabel(state: AgentState): string {
  return state === "running" ? "Running" : STATE_WORDS[state];
}
