import { useEffect, useState } from "react";
import { CLAUDE_COMMANDS, DEFAULT_EFFORT, DEFAULT_MODEL } from "./agentOptions";
import { isLoggedIn } from "./capabilityCache";
import type { AgentChoice } from "./components/ComposerControls";
import { isOnThisMac } from "./machines";
import type { Provider } from "./types";
import { discoverCapabilities } from "./useCapabilities";

export const DEFAULT_CHOICE: AgentChoice = {
  provider: "Claude Code" as Provider,
  command: "claude-lyxa-team",
  model: DEFAULT_MODEL,
  effort: DEFAULT_EFFORT,
};

const OTHER_COMMANDS = CLAUDE_COMMANDS.filter((command) => command !== DEFAULT_CHOICE.command);
const CANDIDATE_COMMANDS = [DEFAULT_CHOICE.command, ...OTHER_COMMANDS];

export function rememberedChoice(saved: string | undefined): AgentChoice {
  if (!saved) return DEFAULT_CHOICE;
  try {
    return { ...DEFAULT_CHOICE, ...(JSON.parse(saved) as Partial<AgentChoice>) };
  } catch {
    return DEFAULT_CHOICE;
  }
}

async function firstSignedInCommand(projectId: string): Promise<string | null> {
  for (const command of CANDIDATE_COMMANDS) {
    const capabilities = await discoverCapabilities({ command, projectId }).catch(() => null);
    if (capabilities && isLoggedIn(capabilities)) return command;
  }
  return null;
}

export function useDefaultChoice(saved: string | undefined, projectId: string | undefined): AgentChoice {
  const [found, setFound] = useState<AgentChoice | null>(null);
  const probedProjectId = !saved && !isOnThisMac() ? projectId : undefined;

  useEffect(() => {
    if (!probedProjectId) return;
    let isCurrent = true;
    void firstSignedInCommand(probedProjectId).then((command) => {
      if (isCurrent && command) setFound({ ...DEFAULT_CHOICE, command });
    });
    return () => {
      isCurrent = false;
    };
  }, [probedProjectId]);

  if (saved) return rememberedChoice(saved);
  return found ?? DEFAULT_CHOICE;
}
