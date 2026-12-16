import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { FlashListRef } from "@shopify/flash-list";
import Animated, {
  Easing,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useDerivedValue,
  useReducedMotion,
  useScrollOffset,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { FollowLatest } from "@/hive/followLatest";
import { chatSizes } from "./chatTheme";
import type { DockMotion } from "./dockMotion";
import { EndGrowth, type RowPlaces } from "./endGrowth";
import type { ThreadRow } from "./threadRows";

export interface ThreadScroller {
  readonly scroller: AnimatedRef<Animated.ScrollView>;
  readonly padding: SharedValue<number>;
  readonly keyboardOffset: number;
  readonly holdFromDrag: () => void;
  readonly onContentSizeChange: (width: number, height: number) => void;
  readonly onLayout: (event: LayoutChangeEvent) => void;
}

const GLIDE = { duration: 440, easing: Easing.out(Easing.poly(4)) };
const MEASURING_MS = 700;
const MOMENTUM_WAIT_MS = 120;
const AT_END = 2;
const FAR_AWAY = Number.MAX_SAFE_INTEGER;

function rowPlacesIn(list: FlashListRef<ThreadRow> | null): RowPlaces {
  const rows = list?.props.data ?? [];
  return {
    firstVisibleKey: () => rows[list?.getFirstVisibleIndex() ?? -1]?.key ?? null,
    topOf: (key) => list?.getLayout(rows.findIndex((row) => row.key === key))?.y ?? null,
  };
}

export function useThreadScroll(motion: DockMotion, list: RefObject<FlashListRef<ThreadRow> | null>) {
  const { foot, lift, room } = motion;
  const isMotionReduced = useReducedMotion();
  const scroller = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroller);
  const contentHeight = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const lag = useSharedValue(0);
  const isFollowing = useSharedValue(true);
  const isHeld = useSharedValue(false);
  const isSettled = useSharedValue(false);
  const isFar = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [endGrowth] = useState(() => new EndGrowth());
  const [follow] = useState(() => new FollowLatest(chatSizes.nearLatest));
  const [isAtLatest, setIsAtLatest] = useState(true);
  const [isReadingBack, setIsReadingBack] = useState(false);

  const padding = useDerivedValue(() => room.get() + foot + chatSizes.threadAir);
  const end = useDerivedValue(() =>
    Math.max(0, contentHeight.get() + padding.get() + lift.get() - viewportHeight.get()),
  );

  const publish = useCallback(() => {
    const isLatest = follow.isFollowingLatest();
    isFollowing.set(isLatest);
    setIsAtLatest(isLatest || !isFar.current);
  }, [follow, isFollowing]);

  const crossed = useCallback(
    (isFarNow: boolean) => {
      isFar.current = isFarNow;
      follow.scrolled(isFarNow ? FAR_AWAY : 0);
      publish();
    },
    [follow, publish],
  );

  useAnimatedReaction(
    () => {
      const reach = isFollowing.get() || isHeld.get() ? chatSizes.nearLatest : AT_END;
      return contentHeight.get() > 0 && end.get() - offset.get() > reach;
    },
    (isFarNow, wasFar) => {
      if (isFarNow !== wasFar) scheduleOnRN(crossed, isFarNow);
    },
  );

  useAnimatedReaction(
    () => contentHeight.get() > 0 && end.get() - offset.get() > chatSizes.slimAfter,
    (isBack, wasBack) => {
      if (isBack !== wasBack) scheduleOnRN(setIsReadingBack, isBack);
    },
  );

  const pinToLatest = useCallback(() => {
    "worklet";
    if (isFollowing.get() && !isHeld.get()) scrollTo(scroller, 0, Math.max(0, end.get() - lag.get()), false);
  }, [end, isFollowing, isHeld, lag, scroller]);

  useAnimatedReaction(
    () => (isFollowing.get() && !isHeld.get() ? Math.max(0, end.get() - lag.get()) : null),
    (target, previous) => {
      if (target === null || target === previous) return;
      pinToLatest();
      requestAnimationFrame(pinToLatest);
    },
  );

  useEffect(() => () => clearTimeout(settling.current), []);

  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      const growth = endGrowth.resizedTo(height, rowPlacesIn(list.current));
      scheduleOnUI(() => {
        "worklet";
        contentHeight.set(height);
        if (!isSettled.get() || isMotionReduced || growth >= viewportHeight.get()) {
          lag.set(0);
          return;
        }
        if (growth === 0) return;
        lag.set(Math.max(0, lag.get() + growth));
        lag.set(withTiming(0, GLIDE));
      });
    },
    [contentHeight, endGrowth, isSettled, isMotionReduced, lag, list, viewportHeight],
  );

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => viewportHeight.set(event.nativeEvent.layout.height),
    [viewportHeight],
  );

  const userHolds = useCallback(() => {
    clearTimeout(settling.current);
    isHeld.set(true);
    follow.userScrollStarted();
    follow.scrolled(isFar.current ? FAR_AWAY : 0);
  }, [follow, isHeld]);

  const userLetGo = useCallback(() => {
    clearTimeout(settling.current);
    follow.scrolled(isFar.current ? FAR_AWAY : 0);
    follow.userScrollEnded();
    publish();
    isHeld.set(false);
  }, [follow, isHeld, publish]);

  const fingerLifted = useCallback(() => {
    clearTimeout(settling.current);
    settling.current = setTimeout(userLetGo, MOMENTUM_WAIT_MS);
  }, [userLetGo]);

  const scrolledWithoutFinger = useCallback(() => {
    userHolds();
    fingerLifted();
  }, [userHolds, fingerLifted]);

  useAnimatedReaction(
    () => offset.get(),
    (now, before) => {
      if (!isSettled.get()) {
        if (now < end.get() - lag.get()) pinToLatest();
        return;
      }
      const isMovingUp = before !== null && now < before - 1;
      if (!isMovingUp || !isFollowing.get() || isHeld.get()) return;
      if (end.get() - lag.get() - now > chatSizes.nearLatest) scheduleOnRN(scrolledWithoutFinger);
    },
  );

  const holdFromDrag = useCallback(() => {
    "worklet";
    isHeld.set(true);
    scheduleOnRN(userHolds);
  }, [isHeld, userHolds]);

  const toLatest = useCallback(() => {
    clearTimeout(settling.current);
    follow.jumpedToLatest();
    setIsAtLatest(true);
    scheduleOnUI(() => {
      "worklet";
      const distance = Math.max(0, end.get() - offset.get());
      lag.set(isMotionReduced ? 0 : Math.min(distance, viewportHeight.get()));
      isHeld.set(false);
      isFollowing.set(true);
      if (!isMotionReduced) lag.set(withTiming(0, GLIDE));
    });
  }, [end, follow, isFollowing, isHeld, isMotionReduced, lag, offset, viewportHeight]);

  const leaveLatest = useCallback(() => {
    follow.jumpedAway();
    publish();
  }, [follow, publish]);

  const settle = useCallback(() => {
    isSettled.set(false);
    const measuring = setTimeout(() => {
      scheduleOnUI(() => {
        "worklet";
        isSettled.set(true);
        pinToLatest();
      });
    }, MEASURING_MS);
    return () => clearTimeout(measuring);
  }, [isSettled, pinToLatest]);

  const threadScroller = useMemo(
    (): ThreadScroller => ({
      scroller,
      padding,
      keyboardOffset: foot - chatSizes.dockGap,
      holdFromDrag,
      onContentSizeChange,
      onLayout,
    }),
    [scroller, padding, foot, holdFromDrag, onContentSizeChange, onLayout],
  );

  return {
    threadScroller,
    listeners: { onScrollEndDrag: fingerLifted, onMomentumScrollBegin: userHolds, onMomentumScrollEnd: userLetGo },
    isAtLatest,
    isReadingBack: isReadingBack && !isAtLatest,
    settle,
    toLatest,
    leaveLatest,
  };
}
