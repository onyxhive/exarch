import type { SavedHive } from "./savedHives.ts";

export const MAX_SHARED_PROMPT_LENGTH = 20_000;

export interface SharedContent {
  text?: string | null;
  webUrl?: string | null;
}

export type ShareRoute =
  | { pathname: "/[hiveId]/new"; params: { hiveId: string; prompt: string } }
  | { pathname: "/share"; params: { prompt: string } }
  | { pathname: "/" };

export function sharedPrompt(shared: SharedContent): string {
  const text = shared.text?.trim() || shared.webUrl?.trim() || "";
  return text.slice(0, MAX_SHARED_PROMPT_LENGTH);
}

export function shareRoute(prompt: string, hives: SavedHive[]): ShareRoute {
  if (hives.length === 0) return { pathname: "/" };
  if (hives.length > 1) return { pathname: "/share", params: { prompt } };
  return { pathname: "/[hiveId]/new", params: { hiveId: hives[0].id, prompt } };
}
