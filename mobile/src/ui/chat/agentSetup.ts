import type { ChatOptions } from "@desktop/api";
import type { AgentProfile } from "@desktop/agentEvents";
import type { PermissionMode } from "@desktop/permissionModes";
import { CLAUDE_COMMANDS } from "../../../../src/agentOptions.ts";
import {
  agentTypeOptions,
  reasoningChangeOf,
  reasoningOptions,
  reasoningValueOf,
  SPEED_OPTIONS,
  speedOf,
} from "../../hive/options.ts";

interface Option {
  readonly value: string;
  readonly label: string;
}

export interface SetupLists {
  readonly commands?: readonly string[];
  readonly models: readonly Option[];
  readonly efforts: string[];
  readonly agents: AgentProfile[];
  readonly isUltracodeAvailable: boolean;
}

export interface SetupChoice {
  readonly label: string;
  readonly isPicked: boolean;
  readonly change: Partial<ChatOptions>;
}

export interface SetupRow {
  readonly label: string;
  readonly value: string;
  readonly isLocked: boolean;
  readonly choices: readonly SetupChoice[];
}

type IsLockedChange = (change: Partial<ChatOptions>) => boolean;

const PERMISSION_LABELS: Readonly<Record<PermissionMode, string>> = {
  default: "Ask every time",
  acceptEdits: "Accept edits",
  auto: "Auto",
  plan: "Plan only",
  bypassPermissions: "Full access",
};
const EFFORT_LABELS: Readonly<Record<string, string>> = { xhigh: "Extra high" };
const CHIP_SEPARATOR = " · ";

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function effortLabel(effort: string): string {
  return EFFORT_LABELS[effort] ?? capitalized(effort);
}

function rowOf(
  label: string,
  picked: string,
  options: readonly Option[],
  changeTo: (value: string) => Partial<ChatOptions>,
): SetupRow {
  const choices = options.map((option) => ({
    label: option.label,
    isPicked: option.value === picked,
    change: changeTo(option.value),
  }));
  return { label, value: choices.find((choice) => choice.isPicked)?.label ?? picked, isLocked: false, choices };
}

function modelOptions(lists: SetupLists): Option[] {
  return lists.models.map(({ value, label }) => ({ value, label: capitalized(label) }));
}

function reasoningRow(options: ChatOptions, lists: SetupLists): SetupRow {
  const choices = reasoningOptions(lists.efforts, lists.isUltracodeAvailable).map(({ value, label }) => ({
    value,
    label: effortLabel(label),
  }));
  const row = rowOf("Reasoning", reasoningValueOf(options.effort, options.ultracode), choices, reasoningChangeOf);
  return { ...row, value: capitalized(row.value) };
}

function withLock(row: SetupRow, isLockedChange: IsLockedChange): SetupRow {
  const others = row.choices.filter((choice) => !choice.isPicked);
  const open = others.filter((choice) => !isLockedChange(choice.change));
  const isLocked = others.length > 0 && open.length === 0;
  return { ...row, isLocked, choices: row.choices.filter((choice) => choice.isPicked || open.includes(choice)) };
}

export function setupRows(options: ChatOptions, lists: SetupLists, isLockedChange?: IsLockedChange): SetupRow[] {
  const plain = (value: string): Option => ({ value, label: value });
  const rows = [
    rowOf("Account", options.command, (lists.commands ?? CLAUDE_COMMANDS).map(plain), (command) => ({ command })),
    rowOf("Model", options.model, modelOptions(lists), (model) => ({ model })),
    reasoningRow(options, lists),
    rowOf("Speed", speedOf(options.fastMode), SPEED_OPTIONS, (speed) => ({ fastMode: speed === "fast" })),
    rowOf(
      "Permissions",
      options.permissionMode,
      Object.entries(PERMISSION_LABELS).map(([value, label]) => ({ value, label })),
      (mode) => ({ permissionMode: mode as PermissionMode }),
    ),
    rowOf("Agent", options.agent, agentTypeOptions(lists.agents), (agent) => ({ agent })),
  ];
  return isLockedChange ? rows.map((row) => withLock(row, isLockedChange)) : rows;
}

export function setupLabel(options: ChatOptions, lists: SetupLists): string {
  const model = modelOptions(lists).find(({ value }) => value === options.model)?.label ?? capitalized(options.model);
  const reasoning = reasoningRow(options, lists).value;
  return [model, reasoning].filter(Boolean).join(CHIP_SEPARATOR);
}
