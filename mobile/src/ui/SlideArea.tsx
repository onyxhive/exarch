import { use, type ReactElement } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import { useNavigation, useRoute } from "expo-router";
import { CommonActions, useNavigationState } from "expo-router/react-navigation";
import { GestureDetector, GestureStateManager, State, usePanGesture } from "react-native-gesture-handler";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { lightHaptic } from "./haptics";
import { easings, timings } from "./motion";
import { SlideContext, type Slide } from "./slideContext";
import { shouldClose, slideIntent, slideOutMs } from "./slideDecision";
import { BACK_GESTURE_EDGE } from "./theme";

const KEEPS_OFF_SCREEN_EDGE = { left: -BACK_GESTURE_EDGE };

export function SlideArea({ children }: { children: ReactElement }) {
  const slide = use(SlideContext);
  return slide ? <Slidable slide={slide}>{children}</Slidable> : children;
}

function useHasScreenBelow(): boolean {
  const { key } = useRoute();
  return useNavigationState(({ routes }) => routes[0].key !== key);
}

function useLeaveScreen(): () => void {
  const navigation = useNavigation();
  const { key } = useRoute();

  return () => {
    const stack = navigation.getState();
    if (!stack?.routes.some((route) => route.key === key)) return;
    navigation.dispatch({ ...CommonActions.goBack(), source: key, target: stack.key });
  };
}

function beginLeaving(): void {
  lightHaptic();
  Keyboard.dismiss();
}

function Slidable({ slide, children }: { slide: Slide; children: ReactElement }) {
  const { offset, holds, isListScrolling } = slide;
  const { width } = useWindowDimensions();
  const hasScreenBelow = useHasScreenBelow();
  const leaveScreen = useLeaveScreen();
  const start = useSharedValue({ x: 0, y: 0, at: 0 });
  const startOffset = useSharedValue(0);
  const isLeaving = useSharedValue(false);

  const pan = usePanGesture({
    enabled: hasScreenBelow,
    manualActivation: true,
    maxPointers: 1,
    hitSlop: KEEPS_OFF_SCREEN_EDGE,
    onTouchesDown: ({ numberOfTouches, changedTouches }) => {
      "worklet";
      if (numberOfTouches > 1) return;
      const [{ absoluteX, absoluteY }] = changedTouches;
      start.set({ x: absoluteX, y: absoluteY, at: Date.now() });
      isListScrolling.set(false);
    },
    onTouchesMove: ({ handlerTag, state, changedTouches }) => {
      "worklet";
      if (state !== State.BEGAN) return;
      if (isLeaving.get() || holds.get() > 0 || isListScrolling.get()) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      const [{ absoluteX, absoluteY }] = changedTouches;
      const { x, y, at } = start.get();
      const intent = slideIntent({ dx: absoluteX - x, dy: absoluteY - y, heldMs: Date.now() - at });
      if (intent === "start") GestureStateManager.activate(handlerTag);
      if (intent === "fail") GestureStateManager.fail(handlerTag);
    },
    onActivate: () => {
      "worklet";
      startOffset.set(offset.get());
    },
    onUpdate: ({ translationX }) => {
      "worklet";
      offset.set(Math.min(width, Math.max(0, startOffset.get() + translationX)));
    },
    onDeactivate: ({ canceled, velocityX }) => {
      "worklet";
      const move = { distance: offset.get(), speed: velocityX, width };
      if (canceled || holds.get() > 0 || !shouldClose(move)) {
        offset.set(withTiming(0, timings.settle));
        return;
      }
      isLeaving.set(true);
      scheduleOnRN(beginLeaving);
      offset.set(
        withTiming(width, { duration: slideOutMs(move), easing: easings.drawer }, () => {
          scheduleOnRN(leaveScreen);
        }),
      );
    },
  });

  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}
