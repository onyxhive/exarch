import { useEffect, useRef, useState } from "react";

const RELEASE_MS = 600;

export function useHeldRows<T>(latest: readonly T[]) {
  const [held, setHeld] = useState<readonly T[] | null>(null);
  const releasing = useRef<ReturnType<typeof setTimeout> | null>(null);

  function stopReleasing() {
    if (releasing.current) clearTimeout(releasing.current);
    releasing.current = null;
  }

  function hold() {
    stopReleasing();
    setHeld((current) => current ?? latest);
  }

  function release() {
    stopReleasing();
    setHeld(null);
  }

  function releaseSoon() {
    stopReleasing();
    releasing.current = setTimeout(release, RELEASE_MS);
  }

  useEffect(
    () => () => {
      if (releasing.current) clearTimeout(releasing.current);
    },
    [],
  );

  const touches = {
    onTouchStart: hold,
    onTouchEnd: releaseSoon,
    onTouchCancel: releaseSoon,
    onScrollBeginDrag: hold,
    onScrollEndDrag: releaseSoon,
    onMomentumScrollBegin: hold,
    onMomentumScrollEnd: releaseSoon,
  };

  return { rows: held ?? latest, release, touches };
}
