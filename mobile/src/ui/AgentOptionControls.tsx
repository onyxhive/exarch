import type { ChatOptions } from "@desktop/api";
import { effortOptionsFor, modelChoices } from "@desktop/agentChoices";
import type { AgentProfile, ModelOption } from "@desktop/agentEvents";
import { CLAUDE_COMMANDS } from "@desktop/agentOptions";
import type { PermissionMode } from "@desktop/permissionModes";
import {
  agentTypeOptions,
  reasoningChangeOf,
  reasoningOptions,
  reasoningValueOf,
  SPEED_OPTIONS,
  speedOf,
  type Speed,
} from "@/hive/options";
import { Dropdown, type DropdownOption } from "./Dropdown";
import { PERMISSION_MODE_OPTIONS } from "./options";

export interface AgentOptionLists {
  commands?: string[];
  models: ModelOption[];
  agents: AgentProfile[];
  isUltracodeAvailable: boolean;
}

interface AgentOptionControlsProps {
  look: "row" | "chip";
  options: ChatOptions;
  lists: AgentOptionLists;
  onChange: (change: Partial<ChatOptions>) => void;
}

function plainOptions(values: string[]): DropdownOption<string>[] {
  return values.map((value) => ({ value, label: value }));
}

export function AgentOptionControls({ look, options, lists, onChange }: AgentOptionControlsProps) {
  const models = modelChoices(lists.models);
  const efforts = effortOptionsFor(lists.models.find((model) => model.value === options.model));
  return (
    <>
      <Dropdown
        look={look}
        label="Account"
        value={options.command}
        options={plainOptions(lists.commands ?? CLAUDE_COMMANDS)}
        onChange={(command) => onChange({ command })}
      />
      <Dropdown
        look={look}
        label="Model"
        value={options.model}
        options={models}
        onChange={(model) => onChange({ model })}
      />
      <Dropdown
        look={look}
        label="Agent"
        value={options.agent}
        options={agentTypeOptions(lists.agents)}
        onChange={(agent) => onChange({ agent })}
      />
      <Dropdown
        look={look}
        label="Reasoning"
        value={reasoningValueOf(options.effort, options.ultracode)}
        options={reasoningOptions(efforts, lists.isUltracodeAvailable)}
        onChange={(choice) => onChange(reasoningChangeOf(choice))}
      />
      <Dropdown<Speed>
        look={look}
        label="Speed"
        value={speedOf(options.fastMode)}
        options={SPEED_OPTIONS}
        onChange={(speed) => onChange({ fastMode: speed === "fast" })}
      />
      <Dropdown<PermissionMode>
        look={look}
        label="Permissions"
        value={options.permissionMode}
        options={PERMISSION_MODE_OPTIONS}
        isLast
        onChange={(permissionMode) => onChange({ permissionMode })}
      />
    </>
  );
}
