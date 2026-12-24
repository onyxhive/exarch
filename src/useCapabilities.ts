import { useEffect, useState } from "react";
import type { Capabilities } from "./agentEvents";
import { api } from "./api";
import { CapabilityCache, loginProblemOf, type CapabilityRequest } from "./capabilityCache";
import type { Suggestion } from "./types";
import { FOLDER_SUFFIX, type SuggestionSources } from "./components/composerTrigger";

interface CapabilityState {
  capabilities: Capabilities | null;
  problem: string | null;
}

const EMPTY_STATE: CapabilityState = { capabilities: null, problem: null };
const cache = new CapabilityCache(({ command, projectId, model }) =>
  api.discoverCapabilities(command, projectId, model),
);

export function discoverCapabilities(request: CapabilityRequest): Promise<Capabilities> {
  return cache.discover(request);
}

export function useCapabilities(command: string, projectId: string | undefined): CapabilityState {
  const [state, setState] = useState<CapabilityState>(EMPTY_STATE);

  useEffect(() => {
    setState(EMPTY_STATE);
    if (!projectId) return;
    let isCurrent = true;
    cache.discover({ command, projectId }).then(
      (capabilities) => isCurrent && setState({ capabilities, problem: loginProblemOf(command, capabilities) }),
      (error) => isCurrent && setState({ capabilities: null, problem: String(error) }),
    );
    return () => {
      isCurrent = false;
    };
  }, [command, projectId]);

  return state;
}

export function useUltracodeAvailability(command: string, projectId: string | undefined, model: string): boolean {
  const [isAvailable, setIsAvailable] = useState(false);

  useEffect(() => {
    setIsAvailable(false);
    if (!projectId) return;
    let isCurrent = true;
    cache.discover({ command, projectId, model }).then(
      (capabilities) => isCurrent && setIsAvailable(capabilities.ultracodeAvailable),
      () => isCurrent && setIsAvailable(false),
    );
    return () => {
      isCurrent = false;
    };
  }, [command, projectId, model]);

  return isAvailable;
}

function fileSuggestion(path: string): Suggestion {
  const kind = path.endsWith(FOLDER_SUFFIX) ? "folder" : "file";
  return { kind, value: `@${path}`, hint: "", description: "" };
}

export function suggestionSources(capabilities: Capabilities | null, files: string[]): SuggestionSources {
  const commands: Suggestion[] = (capabilities?.commands ?? []).map((command) => ({
    kind: "command",
    value: `/${command.name}`,
    hint: command.argumentHint,
    description: command.description,
  }));
  const agents: Suggestion[] = (capabilities?.agents ?? []).map((agent) => ({
    kind: "agent",
    value: `@agent-${agent.name}`,
    hint: "",
    description: agent.description,
  }));
  return { commands, mentions: [...agents, ...files.map(fileSuggestion)] };
}
