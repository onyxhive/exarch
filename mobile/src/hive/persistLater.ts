import { LiveBatch, type FlushTimer } from "./liveBatch.ts";

export interface PersistLaterInput<T> {
  readonly write: (value: T) => void;
  readonly delayMs: number;
  readonly timer: FlushTimer;
}

export function persistLater<T>(input: PersistLaterInput<T>): LiveBatch<T> {
  return new LiveBatch<T>({
    apply: (values) => input.write(values[values.length - 1]),
    canWait: () => true,
    delayMs: input.delayMs,
    timer: input.timer,
  });
}
