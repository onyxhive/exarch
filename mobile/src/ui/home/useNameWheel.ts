import { useLayoutEffect, useRef } from "react";
import { AccessibilityInfo, useWindowDimensions } from "react-native";
import { GestureStateManager, State, usePanGesture } from "react-native-gesture-handler";
import { cancelAnimation, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { lightHaptic } from "@/ui/haptics";
import { timings } from "@/ui/motion";
import { type } from "@/ui/theme";
import { wheelIntent, wheelPosition, wheelStop } from "@/ui/wheelDecision";
import { CHROME_FONT_SCALE } from "./layout";

export interface WheelName {
  readonly id: string;
  readonly name: string;
}

interface NameWheelOptions {
  readonly names: readonly WheelName[];
  readonly shownId: string | null;
  readonly swipedToId: string | null;
  readonly onSwipe: (id: string) => void;
}

export function useNameWheel({ names, shownId, swipedToId, onSwipe }: NameWheelOptions) {
  const { fontScale } = useWindowDimensions();
  const rowHeight = Math.ceil(type.workspaceTitle.lineHeight * Math.min(fontScale, CHROME_FONT_SCALE));
  const count = names.length;
  const index = Math.max(
    0,
    names.findIndex(({ id }) => id === shownId),
  );
  const position = useSharedValue(index);
  const target = useSharedValue(index);
  const presence = useSharedValue(1);
  const startPosition = useSharedValue(index);
  const touch = useSharedValue({ x: 0, y: 0, at: 0 });
  const lastShownId = useRef(shownId);

  useLayoutEffect(() => {
    const isOther = lastShownId.current !== shownId;
    lastShownId.current = shownId;
    if (isOther && shownId === swipedToId) return;
    target.set(index);
    position.set(index);
    if (!isOther) return;
    presence.set(0);
    presence.set(withTiming(1, timings.settle));
  }, [shownId, index, swipedToId, target, position, presence]);

  function show(next: number) {
    const { id, name } = names[next];
    lightHaptic();
    AccessibilityInfo.announceForAccessibility(name);
    onSwipe(id);
  }

  function turn(step: number) {
    const next = index + step;
    if (!names[next]) return;
    target.set(next);
    position.set(withTiming(next, timings.settle));
    show(next);
  }

  const swipe = usePanGesture({
    enabled: count > 1,
    manualActivation: true,
    maxPointers: 1,
    onTouchesDown: ({ numberOfTouches, changedTouches }) => {
      "worklet";
      if (numberOfTouches > 1) return;
      const [{ absoluteX, absoluteY }] = changedTouches;
      touch.set({ x: absoluteX, y: absoluteY, at: Date.now() });
    },
    onTouchesMove: ({ handlerTag, state, changedTouches }) => {
      "worklet";
      if (state !== State.BEGAN) return;
      const [{ absoluteX, absoluteY }] = changedTouches;
      const { x, y, at } = touch.get();
      const intent = wheelIntent({ dx: absoluteX - x, dy: absoluteY - y, heldMs: Date.now() - at });
      if (intent === "start") GestureStateManager.activate(handlerTag);
      if (intent === "fail") GestureStateManager.fail(handlerTag);
    },
    onActivate: () => {
      "worklet";
      cancelAnimation(position);
      startPosition.set(position.get());
    },
    onUpdate: ({ translationY }) => {
      "worklet";
      const moved = -translationY / rowHeight;
      position.set(wheelPosition({ start: startPosition.get(), moved, base: target.get(), count }));
    },
    onDeactivate: ({ canceled, translationY, velocityY }) => {
      "worklet";
      const base = target.get();
      const touchMs = Date.now() - touch.get().at;
      const release = { distance: -translationY, speed: -velocityY, touchMs, rowHeight, base, count };
      const stop = canceled ? base : wheelStop(release);
      position.set(withTiming(stop, timings.settle));
      if (stop === base) return;
      target.set(stop);
      scheduleOnRN(show, stop);
    },
  });

  return { swipe, turn, position, presence, rowHeight, previous: names[index - 1], next: names[index + 1] };
}
