import { use, useEffect, useEffectEvent, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { AwakeContext } from "@/hive/AwakeContext";
import { sizes } from "@/ui/theme";

const RELEASE_MS = 600;

export function useHeldRows<T>(latest: readonly T[]) {
  const [held, setHeld] = useState<readonly T[] | null>(null);
  const isAwake = use(AwakeContext);
  const isAtTop = useRef(true);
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
    if (!isAtTop.current) return;
    releasing.current = setTimeout(release, RELEASE_MS);
  }

  useEffect(
    () => () => {
      if (releasing.current) clearTimeout(releasing.current);
    },
    [],
  );

  const releaseOutOfSight = useEffectEvent(release);
  useEffect(() => {
    if (!isAwake) releaseOutOfSight();
  }, [isAwake]);

  const touches = {
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      isAtTop.current = nativeEvent.contentOffset.y < sizes.listRow;
    },
    onScrollToTop: releaseSoon,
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
