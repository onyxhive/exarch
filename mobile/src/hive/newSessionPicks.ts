import type { ChatOptions } from "@desktop/api";
import { CLAUDE_COMMANDS } from "../../../src/agentOptions.ts";
import { PERMISSION_MODES, type PermissionMode } from "../../../src/permissionModes.ts";

export interface NewSessionPicks {
  workspaceId: string | null;
  projectId: string | null;
  options: Partial<ChatOptions>;
}

export const NO_PICKS: NewSessionPicks = { workspaceId: null, projectId: null, options: {} };

type Stored = Record<string, unknown>;

export function newSessionPicksKey(cacheKey: string): string {
  return `${cacheKey}:new-session-picks`;
}

export function isStoredRecord(value: unknown): value is Stored {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function flagOf(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function permissionModeOf(value: unknown): PermissionMode | undefined {
  return PERMISSION_MODES.find((mode) => mode === value);
}

function rememberedOptions(stored: unknown): Partial<ChatOptions> {
  if (!isStoredRecord(stored)) return {};
  const options: Partial<ChatOptions> = {
    command: CLAUDE_COMMANDS.find((command) => command === stored.command),
    model: textOf(stored.model),
    effort: textOf(stored.effort),
    permissionMode: permissionModeOf(stored.permissionMode),
    fastMode: flagOf(stored.fastMode),
    ultracode: flagOf(stored.ultracode),
    agent: textOf(stored.agent),
  };
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
}

export function rememberedPicks(stored: Stored | null): NewSessionPicks {
  if (!stored) return NO_PICKS;
  return {
    workspaceId: textOf(stored.workspaceId) ?? null,
    projectId: textOf(stored.projectId) ?? null,
    options: rememberedOptions(stored.options),
  };
}
