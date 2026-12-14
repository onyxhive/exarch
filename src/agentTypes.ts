import type { AgentProfile } from "./agentEvents";

export const MAIN_AGENT = "";
export const MAIN_AGENT_LABEL = "Default";
export const MAIN_AGENT_DESCRIPTION = "Claude Code's own main agent";

export function pickAgent(agents: AgentProfile[], preferred: string): string {
  return agents.some((agent) => agent.name === preferred) ? preferred : MAIN_AGENT;
}

export function agentLabelOf(agent: string): string {
  return agent === MAIN_AGENT ? MAIN_AGENT_LABEL : agent;
}
