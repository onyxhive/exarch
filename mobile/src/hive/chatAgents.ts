import type { FeedItem, Step, Subagent, SubagentStatus } from "@desktop/types";

type SubagentItem = Extract<FeedItem, { kind: "subagent" }>;

export interface ChatAgent {
  readonly id: string;
  readonly title: string;
  readonly agentType: string;
  readonly status: SubagentStatus;
  readonly needsApproval: boolean;
  readonly startedAt: number | null;
  readonly lastActivityAt: number | null;
  readonly lastTool: string | null;
  readonly summary: string | null;
  readonly steps: readonly Step[];
}

interface AgentSources {
  readonly listed?: Subagent;
  readonly inFeed?: SubagentItem;
}

const AGENT_LIST_EVENT_KINDS: readonly string[] = ["subagentStarted", "subagentFinished", "turnEnded", "processExited"];
const NO_STEPS: readonly Step[] = [];

export function changesAgentList(eventKind: string): boolean {
  return AGENT_LIST_EVENT_KINDS.includes(eventKind);
}

function isSubagentItem(item: FeedItem): item is SubagentItem {
  return item.kind === "subagent";
}

function awaitedToolIds(items: readonly FeedItem[]): Set<string> {
  return new Set(items.flatMap((item) => (item.kind === "permission" && item.toolUseId ? [item.toolUseId] : [])));
}

function milliseconds(time: string | null | undefined): number | null {
  return time ? Date.parse(time) : null;
}

function statusOf({ listed, inFeed }: AgentSources): SubagentStatus {
  const isFinishedInFeed = inFeed !== undefined && inFeed.status !== "running";
  return isFinishedInFeed ? inFeed.status : (listed?.status ?? "running");
}

function agentOf(id: string, sources: AgentSources, awaited: ReadonlySet<string>): ChatAgent {
  const { listed, inFeed } = sources;
  const agentType = inFeed?.agentType ?? listed?.agentType ?? "";
  const steps = inFeed?.steps ?? NO_STEPS;
  return {
    id,
    title: inFeed?.description || listed?.description || agentType,
    agentType,
    status: statusOf(sources),
    needsApproval: steps.some((step) => awaited.has(step.id)),
    startedAt: milliseconds(listed?.startedAt),
    lastActivityAt: milliseconds(listed?.lastActivityAt),
    lastTool: inFeed?.lastTool ?? listed?.lastTool ?? null,
    summary: inFeed?.summary || listed?.summary || null,
    steps,
  };
}

export function chatAgents(items: readonly FeedItem[], listed: readonly Subagent[]): ChatAgent[] {
  const awaited = awaitedToolIds(items);
  const inFeed = new Map(items.filter(isSubagentItem).map((item) => [item.toolUseId, item]));
  const listedById = new Map(listed.map((agent) => [agent.toolUseId, agent]));
  const ids = new Set([...listedById.keys(), ...inFeed.keys()]);
  return [...ids].map((id) => agentOf(id, { listed: listedById.get(id), inFeed: inFeed.get(id) }, awaited));
}

export function agentElapsedMs(agent: ChatAgent, now: number): number | null {
  if (agent.startedAt === null) return null;
  const end = agent.status === "running" ? now : (agent.lastActivityAt ?? now);
  return Math.max(0, end - agent.startedAt);
}
