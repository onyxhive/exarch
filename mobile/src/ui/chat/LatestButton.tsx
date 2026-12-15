import { StyleSheet, View } from "react-native";
import Animated, { FadeOutDown, Keyframe } from "react-native-reanimated";
import { Icon } from "../Icon";
import { timings } from "../motion";
import { PressableScale } from "../PressableScale";
import { colors, motion, radii, shadows } from "../theme";
import { chatSizes } from "./chatTheme";

const ICON_SIZE = 21;
const RISE = 6;
const HIT_SLOP = 4;
const PRESSED_SCALE = 0.95;

const rising = new Keyframe({
  from: { opacity: 0, transform: [{ translateY: RISE }] },
  to: { opacity: 1, transform: [{ translateY: 0 }], easing: timings.menuOpen.easing },
}).duration(motion.durations.menuOpen);
const leaving = FadeOutDown.duration(motion.durations.fadeOut);

export function LatestButton({ isShown, onPress }: { isShown: boolean; onPress: () => void }) {
  if (!isShown) return null;
  return (
    <View style={styles.place} pointerEvents="box-none">
      <Animated.View entering={rising} exiting={leaving}>
        <PressableScale
          style={styles.button}
          color={colors.float}
          pressedColor={colors.floatPressed}
          pressedScale={PRESSED_SCALE}
          hitSlop={HIT_SLOP}
          onPress={onPress}
          accessibilityLabel="Go to the latest message"
        >
          <Icon name="arrowDown" size={ICON_SIZE} color={colors.bright} />
        </PressableScale>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: {
    position: "absolute",
    top: -(chatSizes.latestButton + 12),
    left: 0,
    right: 0,
    alignItems: "center",
  },
  button: {
    width: chatSizes.latestButton,
    height: chatSizes.latestButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    boxShadow: shadows.floating,
  },
});
