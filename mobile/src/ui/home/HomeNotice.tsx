import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { PressableScale } from "@/ui/PressableScale";
import { colors, motion, radii, space, TOUCH_TARGET, type } from "@/ui/theme";

export interface Notice {
  readonly title: string;
  readonly detail: string;
  readonly action: { readonly label: string; readonly onPress: () => void } | null;
}

const appearing = FadeIn.duration(motion.durations.fadeIn);
const leaving = FadeOut.duration(motion.durations.fadeOut);

export function HomeNotice({ notice }: { notice: Notice }) {
  return (
    <Animated.View
      entering={appearing}
      exiting={leaving}
      style={styles.notice}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View style={styles.text}>
        <Text style={styles.title}>{notice.title}</Text>
        <Text style={styles.detail}>{notice.detail}</Text>
      </View>
      {notice.action && (
        <PressableScale
          style={styles.action}
          color={colors.control}
          pressedColor={colors.floatPressed}
          onPress={notice.action.onPress}
        >
          <Text style={styles.actionLabel}>{notice.action.label}</Text>
        </PressableScale>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.xs,
    marginHorizontal: space.gutter,
    paddingVertical: space.sm,
    paddingLeft: 18,
    paddingRight: space.sm,
    borderRadius: radii.menu,
    backgroundColor: colors.raised,
  },
  text: { flex: 1, paddingVertical: space.xs },
  title: { ...type.body, color: colors.bright, fontWeight: "600" },
  detail: { ...type.label, color: colors.soft },
  action: {
    minHeight: TOUCH_TARGET - 4,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
  },
  actionLabel: { ...type.body, color: colors.bright, fontWeight: "600" },
});
