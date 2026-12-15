import { StyleSheet, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { timings } from "../motion";

const MAX_SCALE = 5;
const TAP_SCALE = 2.5;

function clamp(value: number, limit: number): number {
  "worklet";
  return Math.max(-limit, Math.min(limit, value));
}

export function ZoomablePhoto({ uri, label }: { uri: string; label: string }) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  function settle() {
    "worklet";
    const settled = Math.max(1, Math.min(MAX_SCALE, scale.get()));
    scale.set(withTiming(settled, timings.settle));
    x.set(withTiming(clamp(x.get(), ((settled - 1) * width) / 2), timings.settle));
    y.set(withTiming(clamp(y.get(), ((settled - 1) * height) / 2), timings.settle));
  }

  const pinch = usePinchGesture({
    onActivate: () => {
      "worklet";
      startScale.set(scale.get());
    },
    onUpdate: (event) => {
      "worklet";
      scale.set(startScale.get() * event.scale);
    },
    onDeactivate: () => {
      "worklet";
      settle();
    },
  });

  const pan = usePanGesture({
    onActivate: () => {
      "worklet";
      startX.set(x.get());
      startY.set(y.get());
    },
    onUpdate: (event) => {
      "worklet";
      if (scale.get() <= 1) return;
      x.set(startX.get() + event.translationX);
      y.set(startY.get() + event.translationY);
    },
    onDeactivate: () => {
      "worklet";
      settle();
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      "worklet";
      const isZoomed = scale.get() > 1;
      scale.set(withTiming(isZoomed ? 1 : TAP_SCALE, timings.settle));
      x.set(withTiming(0, timings.settle));
      y.set(withTiming(0, timings.settle));
    },
  });

  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);
  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.frame, moved]}>
        <Image source={uri} style={styles.photo} contentFit="contain" accessibilityLabel={label} />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  photo: { flex: 1 },
});
