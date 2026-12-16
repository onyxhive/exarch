import type { AgentEvent } from "./agentEvents";

export type LineEvent = AgentEvent & { readonly lineId?: string; readonly happenedAt?: number };

export function withTime(event: LineEvent): LineEvent {
  return event.happenedAt === undefined ? { ...event, happenedAt: Date.now() } : event;
}

export class LoadedHistory {
  private lineIds = new Set<string>();
  private textMessageIds = new Set<string>();

  record(history: readonly LineEvent[]): void {
    this.lineIds = new Set(history.flatMap((event) => (event.lineId ? [event.lineId] : [])));
    this.textMessageIds = new Set(history.flatMap((event) => (event.kind === "text" ? [event.messageId] : [])));
  }

  contains(event: LineEvent): boolean {
    if (event.kind === "textDelta") return this.textMessageIds.has(event.messageId);
    return event.lineId !== undefined && this.lineIds.has(event.lineId);
  }
}
