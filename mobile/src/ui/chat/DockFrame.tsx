import { useRef, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import { timings } from "../motion";
import { colors, radii, shadows } from "../theme";
import { chatSizes } from "./chatTheme";
import type { DockMotion } from "./dockMotion";

interface DockFrameProps {
  motion: DockMotion;
  keepsRoom: boolean;
  above?: ReactNode;
  children: ReactNode;
}

const LINE_GROWTH = 30;
const FADE_ABOVE = 20;
const FADE_BEHIND = 6;
const BELOW_SCREEN = 900;

export function DockFrame({ motion, keepsRoom, above, children }: DockFrameProps) {
  const { foot, lift, height, room } = motion;
  const isMotionReduced = useReducedMotion();
  const shownHeight = useRef(0);

  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() }] }));
  const sized = useAnimatedStyle(() => ({ height: height.get() }));

  function fit({ nativeEvent }: LayoutChangeEvent) {
    const next = nativeEvent.layout.height;
    const growth = next - shownHeight.current;
    const isTyping = growth >= 0 && growth <= LINE_GROWTH;
    const isInstant = shownHeight.current === 0 || isTyping || isMotionReduced;
    shownHeight.current = next;
    const reach = () => (isInstant ? next : withTiming(next, timings.reorder));
    height.set(reach());
    if (!keepsRoom) room.set(reach());
  }

  return (
    <Animated.View style={[styles.anchor, { bottom: foot }, lifted]} pointerEvents="box-none">
      <View style={styles.backdrop} pointerEvents="none">
        <View style={styles.fade} />
        <View style={styles.solid} />
      </View>
      {above}
      <Animated.View style={[styles.dock, sized]}>
        <View style={styles.content} onLayout={fit}>
          {children}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", left: 0, right: 0 },
  backdrop: { position: "absolute", top: -FADE_ABOVE, left: 0, right: 0, bottom: -BELOW_SCREEN },
  fade: {
    height: FADE_ABOVE + FADE_BEHIND,
    experimental_backgroundImage: `linear-gradient(to bottom, ${colors.backgroundClear}, ${colors.background})`,
  },
  solid: { flex: 1, backgroundColor: colors.background },
  dock: {
    marginHorizontal: chatSizes.dockGap,
    overflow: "hidden",
    borderRadius: radii.dock,
    backgroundColor: colors.float,
    boxShadow: shadows.floating,
  },
  content: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
