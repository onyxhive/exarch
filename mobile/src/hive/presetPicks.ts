import type { ChatOptions } from "@desktop/api";
import type { PresetDraft, SessionPreset } from "@desktop/presets";

export interface SessionLaunch {
  workspaceId: string | null;
  projectId: string;
  options: ChatOptions;
  prompt: string;
}

export interface PresetSource {
  name: string;
  projectId: string;
  options: ChatOptions;
  prompt: string;
}

export function launchOfPreset({ workspaceId, projectId, options, prompt }: SessionPreset): SessionLaunch {
  return { workspaceId, projectId, options, prompt: prompt ?? "" };
}

export function presetDraftOf({ name, projectId, options, prompt }: PresetSource): PresetDraft {
  const trimmedPrompt = prompt.trim();
  return { name: name.trim(), projectId, options, prompt: trimmedPrompt === "" ? null : trimmedPrompt };
}
