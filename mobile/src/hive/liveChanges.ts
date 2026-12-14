import type { LineEvent } from "./loadBuffer.ts";

function isKnownEditStart(history: readonly LineEvent[], toolUseId: string): boolean {
  return history.some((known) => known.kind === "toolStarted" && known.toolUseId === toolUseId);
}

export function withLiveChange(history: readonly LineEvent[], event: LineEvent): readonly LineEvent[] {
  if (event.kind === "toolFinished") return event.isError ? [...history, event] : history;
  if (event.kind !== "toolStarted" || !event.summary.edits) return history;
  if (isKnownEditStart(history, event.toolUseId)) return history;
  return [...history, event];
}
