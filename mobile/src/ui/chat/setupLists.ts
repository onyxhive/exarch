import type { Capabilities } from "@desktop/agentEvents";
import { effortOptionsFor, modelChoices } from "@desktop/agentChoices";
import type { SetupLists } from "./agentSetup";

interface SetupSource {
  commands?: readonly string[];
  capabilities: Capabilities | null;
  model: string;
  isUltracodeAvailable: boolean;
}

export function setupListsOf({ commands, capabilities, model, isUltracodeAvailable }: SetupSource): SetupLists {
  const models = capabilities?.models ?? [];
  return {
    commands,
    models: modelChoices(models).map(({ value, label }) => ({ value, label })),
    efforts: effortOptionsFor(models.find((candidate) => candidate.value === model)),
    agents: capabilities?.agents ?? [],
    isUltracodeAvailable,
  };
}
