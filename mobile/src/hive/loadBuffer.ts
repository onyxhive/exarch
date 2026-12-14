import type { AgentEvent } from "@desktop/agentEvents";

export type LineEvent = AgentEvent & { readonly lineId?: string };

export class LoadBuffer<T> {
  private held: T[] | null = null;

  isHolding(): boolean {
    return this.held !== null;
  }

  begin(): void {
    this.held = [];
  }

  hold(item: T): void {
    this.held?.push(item);
  }

  heldItems(): readonly T[] {
    return this.held ?? [];
  }

  end(): void {
    this.held = null;
  }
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
