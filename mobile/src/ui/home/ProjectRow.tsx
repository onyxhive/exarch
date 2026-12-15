import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { Project } from "@desktop/types";
import type { ChatCounts } from "@/hive/board";
import { blockedCount } from "@/hive/useScopeCounts";
import { Icon } from "@/ui/Icon";
import { easings } from "@/ui/motion";
import { PressableScale } from "@/ui/PressableScale";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, fonts, type } from "@/ui/theme";

interface ProjectRowProps {
  project: Project;
  path: string;
  counts: ChatCounts | undefined;
  hasOldCounts: boolean;
  isFresh: boolean;
  onFresh: () => void;
  onPress: () => void;
}

const ICON_SIZE = 24;
const GLYPH_SIZE = 20;
const FRESH_FADE = { duration: 1600, easing: easings.out };

function signalOf(counts: ChatCounts | undefined): { status: "permission" | "running" | "review"; label: string } | null {
  if (!counts) return null;
  if (blockedCount(counts) > 0) return { status: "permission", label: "Needs you" };
  if (counts.running > 0) return { status: "running", label: "Running" };
  if (counts.review > 0) return { status: "review", label: "Finished chats" };
  return null;
}

export function ProjectRow({
  project,
  path,
  counts,
  hasOldCounts,
  isFresh,
  onFresh,
  onPress,
}: ProjectRowProps) {
  const signal = signalOf(counts);
  const freshness = useSharedValue(isFresh ? 1 : 0);
  const glow = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(freshness.get(), [0, 1], [colors.raised, colors.fresh]),
  }));

  useEffect(() => {
    freshness.set(withTiming(0, FRESH_FADE));
  }, [freshness]);

  return (
    <Animated.View style={glow} onLayout={isFresh ? onFresh : undefined}>
      <PressableScale
        style={styles.row}
        pressedColor={colors.raisedPressed}
        pressedScale={1}
        onPress={onPress}
        accessibilityLabel={[project.name, path, signal?.label].filter(Boolean).join(", ")}
        accessibilityHint="Opens project actions"
      >
        <Icon name="folder" size={ICON_SIZE} color={colors.soft} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {project.name}
          </Text>
          <Text style={styles.path} numberOfLines={1} ellipsizeMode="middle">
            {path}
          </Text>
        </View>
        {signal && (
          <View style={hasOldCounts && styles.oldSignal}>
            <StatusGlyph status={signal.status} size={GLYPH_SIZE} />
          </View>
        )}
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    minHeight: 66,
    paddingVertical: 9,
    paddingHorizontal: 18,
  },
  text: { flex: 1 },
  oldSignal: { opacity: 0.5 },
  name: { ...type.rowTitle, color: colors.bright, fontWeight: "600" },
  path: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 19, color: colors.soft },
});
