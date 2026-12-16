import { use, type Ref } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type HostInstance,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { HoldContext } from "./HoldContext";
import { timings } from "./motion";

const PRESSED_SCALE = 0.97;
const CLEAR = "transparent";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PressableScaleProps extends Omit<PressableProps, "style"> {
  ref?: Ref<HostInstance>;
  color?: string;
  pressedColor?: string;
  pressedScale?: number;
  style?: StyleProp<ViewStyle>;
}

export function PressableScale({
  color = CLEAR,
  pressedColor = color,
  pressedScale = PRESSED_SCALE,
  style,
  onLongPress,
  onPressIn,
  onPressOut,
  ...pressable
}: PressableScaleProps) {
  const pressed = useSharedValue(0);
  const holdAround = use(HoldContext);

  const response = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(pressed.get(), [0, 1], [color, pressedColor]),
    transform: [{ scale: 1 - pressed.get() * (1 - pressedScale) }],
  }));

  function pressIn(event: GestureResponderEvent) {
    pressed.set(withTiming(1, timings.press));
    onPressIn?.(event);
  }

  function pressOut(event: GestureResponderEvent) {
    pressed.set(withTiming(0, timings.press));
    onPressOut?.(event);
  }

  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...pressable}
      style={[style, response]}
      onLongPress={onLongPress ?? holdAround}
      onPressIn={pressIn}
      onPressOut={pressOut}
    />
  );
}
