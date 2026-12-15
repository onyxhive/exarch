import { use, useMemo, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { MenuOpenContext } from "./Menu";
import { SlideContext, SLIDES_AWAY, useHoldSlide, type Slide } from "./slideContext";
import { colors } from "./theme";

const DIM_OPACITY = 0.4;

export function SlideAway({ children }: { children: ReactNode }) {
  return SLIDES_AWAY ? <SlidingScreen>{children}</SlidingScreen> : children;
}

function SlidingScreen({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const offset = useSharedValue(0);
  const holds = useSharedValue(0);
  const isListScrolling = useSharedValue(false);
  const slide = useMemo((): Slide => ({ offset, holds, isListScrolling }), [offset, holds, isListScrolling]);

  const sliding = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const dimming = useAnimatedStyle(() => ({
    opacity: offset.get() > 0 ? DIM_OPACITY * (1 - offset.get() / width) : 0,
  }));

  return (
    <SlideContext value={slide}>
      <HoldWhileMenuIsOpen />
      <Animated.View style={[styles.dim, dimming]} pointerEvents="none" />
      <Animated.View style={[styles.screen, sliding]}>
        {children}
        <View style={styles.edge} pointerEvents="none" />
      </Animated.View>
    </SlideContext>
  );
}

function HoldWhileMenuIsOpen() {
  useHoldSlide(use(MenuOpenContext));
  return null;
}

const styles = StyleSheet.create({
  dim: { ...StyleSheet.absoluteFill, backgroundColor: colors.void },
  screen: { flex: 1, backgroundColor: colors.background },
  edge: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: -StyleSheet.hairlineWidth,
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.outline,
  },
});
