import type { AgentProfile } from "@desktop/agentEvents";
import type { DropdownOption } from "@/ui/Dropdown";
import { MAIN_AGENT, MAIN_AGENT_DESCRIPTION, MAIN_AGENT_LABEL } from "../../../src/agentTypes.ts";

export const ULTRACODE_CHOICE = "ultracode";
const ULTRACODE_LABEL = "Ultracode";

export type Speed = "standard" | "fast";

export const SPEED_OPTIONS: DropdownOption<Speed>[] = [
  { value: "standard", label: "Standard" },
  { value: "fast", label: "Fast" },
];

export interface ReasoningChange {
  effort?: string;
  ultracode: boolean;
}

export function reasoningOptions(efforts: string[], isUltracodeAvailable: boolean): DropdownOption<string>[] {
  const levels = efforts.map((effort) => ({ value: effort, label: effort }));
  if (!isUltracodeAvailable) return levels;
  return [...levels, { value: ULTRACODE_CHOICE, label: ULTRACODE_LABEL }];
}

export function reasoningValueOf(effort: string, isUltracode: boolean): string {
  return isUltracode ? ULTRACODE_CHOICE : effort;
}

export function reasoningChangeOf(choice: string): ReasoningChange {
  if (choice === ULTRACODE_CHOICE) return { ultracode: true };
  return { effort: choice, ultracode: false };
}

export function agentTypeOptions(agents: AgentProfile[]): DropdownOption<string>[] {
  const main = { value: MAIN_AGENT, label: MAIN_AGENT_LABEL, description: MAIN_AGENT_DESCRIPTION };
  return [main, ...agents.map(({ name, description }) => ({ value: name, label: name, description }))];
}

export function speedOf(isFastMode: boolean): Speed {
  return isFastMode ? "fast" : "standard";
}
