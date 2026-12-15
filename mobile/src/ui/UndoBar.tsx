import { useEffect, useEffectEvent } from "react";
import { StyleSheet, Text } from "react-native";
import Animated, { FadeOut, Keyframe } from "react-native-reanimated";
import { timings } from "./motion";
import { PressableScale } from "./PressableScale";
import { colors, motion, shadows, space, type } from "./theme";

export interface UndoNotice {
  readonly id: number;
  readonly text: string;
  readonly undo?: () => void;
}

interface UndoBarProps {
  notice: UndoNotice | null;
  bottom: number;
  onHide: () => void;
}

const VISIBLE_MS = 6000;
const HEIGHT = 54;
const BUTTON_HEIGHT = 44;
const RISE = 14;

const rising = new Keyframe({
  from: { opacity: 0, transform: [{ translateY: RISE }] },
  to: { opacity: 1, transform: [{ translateY: 0 }], easing: timings.fadeIn.easing },
}).duration(motion.durations.fadeIn);
const leaving = FadeOut.duration(motion.durations.fadeOut);

export function UndoBar({ notice, bottom, onHide }: UndoBarProps) {
  const hide = useEffectEvent(onHide);

  useEffect(() => {
    if (!notice) return;
    const hiding = setTimeout(() => hide(), VISIBLE_MS);
    return () => clearTimeout(hiding);
  }, [notice]);

  if (!notice) return null;

  function undo() {
    onHide();
    notice?.undo?.();
  }

  return (
    <Animated.View
      key={notice.id}
      entering={rising}
      exiting={leaving}
      style={[styles.bar, { bottom }]}
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.text} numberOfLines={1}>
        {notice.text}
      </Text>
      {notice.undo && (
        <PressableScale
          style={styles.button}
          color={colors.bright}
          pressedColor={colors.brightPressed}
          accessibilityLabel={`Undo, ${notice.text}`}
          onPress={undo}
        >
          <Text style={styles.undo}>Undo</Text>
        </PressableScale>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: space.gutter,
    right: space.gutter,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: HEIGHT,
    paddingLeft: 22,
    paddingRight: 6,
    borderRadius: HEIGHT / 2,
    backgroundColor: colors.bright,
    boxShadow: shadows.floating,
  },
  text: { flex: 1, ...type.body, color: colors.ink, fontWeight: "500" },
  button: {
    height: BUTTON_HEIGHT,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderRadius: BUTTON_HEIGHT / 2,
  },
  undo: { ...type.body, color: colors.ink, fontWeight: "600" },
});
