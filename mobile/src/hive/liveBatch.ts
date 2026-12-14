export interface FlushTimer {
  start(flush: () => void, delayMs: number): unknown;
  stop(handle: unknown): void;
}

export interface LiveBatchInput<T> {
  readonly apply: (events: readonly T[]) => void;
  readonly canWait: (event: T) => boolean;
  readonly delayMs: number;
  readonly timer: FlushTimer;
}

export class LiveBatch<T> {
  private readonly input: LiveBatchInput<T>;
  private queued: T[] = [];
  private pendingFlush: unknown = null;

  constructor(input: LiveBatchInput<T>) {
    this.input = input;
  }

  push(event: T): void {
    this.queued.push(event);
    if (!this.input.canWait(event)) return this.flush();
    if (this.pendingFlush !== null) return;
    this.pendingFlush = this.input.timer.start(() => this.flush(), this.input.delayMs);
  }

  flush(): void {
    this.cancelTimer();
    const events = this.queued;
    this.queued = [];
    if (events.length > 0) this.input.apply(events);
  }

  discard(): void {
    this.cancelTimer();
    this.queued = [];
  }

  private cancelTimer(): void {
    if (this.pendingFlush === null) return;
    this.input.timer.stop(this.pendingFlush);
    this.pendingFlush = null;
  }
}

export const TIMEOUT_FLUSH_TIMER: FlushTimer = {
  start: (flush, delayMs) => setTimeout(flush, delayMs),
  stop: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
