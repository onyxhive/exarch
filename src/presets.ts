import type { ChatOptions } from "./api";

export const PRESETS_UPDATED = "presets-updated";

export interface SessionPreset {
  id: string;
  name: string;
  workspaceId: string;
  projectId: string;
  options: ChatOptions;
  prompt: string | null;
}

export interface PresetDraft {
  name: string;
  projectId: string;
  options: ChatOptions;
  prompt: string | null;
}
