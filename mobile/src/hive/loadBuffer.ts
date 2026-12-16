export { LoadedHistory, withTime, type LineEvent } from "../../../src/loadedHistory.ts";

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
