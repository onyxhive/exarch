import { useLayoutEffect, type ReactNode } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { lightHaptic } from "./haptics";
import { Icon, type IconName } from "./Icon";
import { timings } from "./motion";
import { isPastThreshold, shouldCommitSwipe } from "./swipeDecision";
import { colors, radii, space, type } from "./theme";

interface SwipeAction {
  readonly label: string;
  readonly icon: IconName;
}

interface SwipeRowProps {
  itemKey: string;
  action: SwipeAction;
  isEnabled?: boolean;
  onSwipe: () => void;
  children: ReactNode;
}

const START_DISTANCE = 8;
const BACK_GESTURE_EDGE = 24;
const SLIDE_OFF_RATIO = 1.04;
const RETURN_DELAY_MS = 600;
const ICON_STROKE = 2.2;
const KEEPS_OFF_SCREEN_EDGE = { right: -BACK_GESTURE_EDGE };
const ALLOWED_DRIFT: [number, number] = [-START_DISTANCE, START_DISTANCE];

export function SwipeRow({ itemKey, action, isEnabled = true, onSwipe, children }: SwipeRowProps) {
  const { width } = useWindowDimensions();
  const offset = useSharedValue(0);
  const isArmed = useSharedValue(false);
  const armedProgress = useDerivedValue(() => withTiming(isArmed.get() ? 1 : 0, timings.press));

  useLayoutEffect(() => {
    offset.set(0);
    isArmed.set(false);
  }, [itemKey, action.label, offset, isArmed]);

  const pan = usePanGesture({
    enabled: isEnabled,
    activeOffsetX: -START_DISTANCE,
    failOffsetX: START_DISTANCE,
    failOffsetY: ALLOWED_DRIFT,
    hitSlop: KEEPS_OFF_SCREEN_EDGE,
    onUpdate: (event) => {
      "worklet";
      offset.set(Math.min(0, event.translationX));
      const isPast = isPastThreshold(event.translationX);
      if (isPast && !isArmed.get()) scheduleOnRN(lightHaptic);
      isArmed.set(isPast);
    },
    onDeactivate: (event) => {
      "worklet";
      if (event.canceled || !shouldCommitSwipe(offset.get(), event.velocityX)) {
        isArmed.set(false);
        offset.set(withTiming(0, timings.settle));
        return;
      }
      isArmed.set(true);
      offset.set(
        withTiming(-width * SLIDE_OFF_RATIO, timings.slideOff, (isFinished) => {
          if (!isFinished) return;
          scheduleOnRN(onSwipe);
          offset.set(withDelay(RETURN_DELAY_MS, withTiming(0, timings.settle)));
        }),
      );
    },
  });

  const sliding = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.get() }],
    borderTopRightRadius: offset.get() < 0 ? radii.bubble : 0,
    borderBottomRightRadius: offset.get() < 0 ? radii.bubble : 0,
  }));
  const revealed = useAnimatedStyle(() => ({ opacity: offset.get() < 0 ? 1 : 0 }));
  const armed = useAnimatedStyle(() => ({ opacity: armedProgress.get() }));

  return (
    <View>
      <Animated.View style={[styles.underlay, revealed]} aria-hidden pointerEvents="none">
        <SwipeLabel action={action} color={colors.bright} />
        <Animated.View style={[styles.armed, armed]}>
          <SwipeLabel action={action} color={colors.ink} />
        </Animated.View>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.row, sliding]}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

function SwipeLabel({ action, color }: { action: SwipeAction; color: string }) {
  return (
    <View style={styles.label}>
      <Icon name={action.icon} color={color} strokeWidth={ICON_STROKE} />
      <Text style={[styles.labelText, { color }]}>{action.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  underlay: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: space.gutter,
    overflow: "hidden",
    borderRadius: radii.bubble,
    backgroundColor: colors.float,
  },
  armed: { ...StyleSheet.absoluteFill, backgroundColor: colors.bright },
  row: { backgroundColor: colors.background, overflow: "hidden" },
  label: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7,
    paddingRight: space.page,
  },
  labelText: { ...type.body, fontWeight: "600" },
});
