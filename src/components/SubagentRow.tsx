import { Compass, Feather, Flame, Leaf, Orbit, Rocket, Sparkles, Telescope, type LucideIcon } from "lucide-react";
import { COLOR_TONE_CLASS, COLOR_TONES } from "../colorTones";
import type { Subagent } from "../types";
import { cn } from "./ui";

const MS_PER_SECOND = 1000;

const AGENT_TONES = COLOR_TONES.map((tone) => COLOR_TONE_CLASS[tone]);

const AGENT_ICONS: LucideIcon[] = [Sparkles, Rocket, Compass, Feather, Flame, Leaf, Telescope, Orbit];
const HASH_MULTIPLIER = 31;

export type SubagentView = Pick<Subagent, "agentType" | "description" | "status" | "lastTool" | "summary"> &
  Partial<Pick<Subagent, "startedAt" | "lastActivityAt">>;

function hashOf(agentId: string): number {
  let hash = 0;
  for (const char of agentId) hash = (hash * HASH_MULTIPLIER + char.charCodeAt(0)) >>> 0;
  return hash;
}

function identityOf(agentId: string): { tone: string; Icon: LucideIcon } {
  const hash = hashOf(agentId);
  return {
    tone: AGENT_TONES[hash % AGENT_TONES.length],
    Icon: AGENT_ICONS[Math.floor(hash / AGENT_TONES.length) % AGENT_ICONS.length],
  };
}

interface AgentGlyphProps {
  agentId: string;
  className?: string;
}

export function AgentGlyph({ agentId, className }: AgentGlyphProps) {
  const { tone, Icon } = identityOf(agentId);
  return (
    <span className={cn("relative inline-flex size-4 shrink-0 rounded-full bg-background", className)}>
      <span className={cn("inline-flex size-full items-center justify-center rounded-full", tone)}>
        <Icon aria-hidden className="size-[62%]" />
      </span>
    </span>
  );
}

export function elapsedSeconds(agent: SubagentView, now: number): number | null {
  if (!agent.startedAt) return null;
  const end = agent.status === "running" || !agent.lastActivityAt ? now : Date.parse(agent.lastActivityAt);
  return Math.max(0, Math.floor((end - Date.parse(agent.startedAt)) / MS_PER_SECOND));
}

