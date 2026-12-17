import { use, useCallback, useEffect, useRef, useState } from "react";
import { AwakeContext } from "./AwakeContext";
import { runWhenIdleAfter } from "./idle";

const ASLEEP_SHOW_DELAY_MS = 1500;

export function useStateHeldWhileAsleep<T>(initial: T): readonly [T, (next: T) => void] {
  const isAwake = use(AwakeContext);
  const [shown, setShown] = useState(initial);
  const latest = useRef(initial);
  const isAwakeNow = useRef(isAwake);
  const stopWaiting = useRef<(() => void) | null>(null);

  const stopShowingLater = useCallback(() => {
    stopWaiting.current?.();
    stopWaiting.current = null;
  }, []);

  useEffect(() => {
    isAwakeNow.current = isAwake;
    if (!isAwake) return;
    stopShowingLater();
    setShown(() => latest.current);
  }, [isAwake, stopShowingLater]);

  useEffect(() => stopShowingLater, [stopShowingLater]);

  const show = useCallback((next: T) => {
    latest.current = next;
    if (isAwakeNow.current) {
      setShown(() => next);
      return;
    }
    if (stopWaiting.current) return;
    stopWaiting.current = runWhenIdleAfter(ASLEEP_SHOW_DELAY_MS, () => {
      stopWaiting.current = null;
      setShown(() => latest.current);
    });
  }, []);

  return [shown, show] as const;
}
