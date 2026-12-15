import { StyleSheet, Text, View } from "react-native";
import type { HomeSection } from "@/hive/homeSections";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, space, TOUCH_TARGET, type } from "@/ui/theme";
import { GLYPH_COLUMN } from "./layout";

interface SectionHeadingProps {
  title: string;
  isFirst: boolean;
  onSkip: (() => void) | null;
}

interface ShowAllRowProps {
  section: HomeSection;
  onPress: () => void;
}

const TITLE_INDENT = space.page + GLYPH_COLUMN + 13;
const SKELETON_ROWS = [0.62, 0.48, 0.7];
const LINE_HEIGHT = 12;

export function SectionHeading({ title, isFirst, onSkip }: SectionHeadingProps) {
  return (
    <View style={[styles.heading, isFirst && styles.firstHeading]}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {onSkip && (
        <PressableScale style={styles.skip} onPress={onSkip} accessibilityHint="Shows the next chat that waits for you">
          <Text style={styles.skipLabel}>Skip</Text>
        </PressableScale>
      )}
    </View>
  );
}

export function ShowAllRow({ section, onPress }: ShowAllRowProps) {
  return (
    <PressableScale
      style={styles.showAll}
      pressedColor={colors.raised}
      pressedScale={1}
      onPress={onPress}
      accessibilityLabel={`Show all ${section.count} in ${section.title}`}
    >
      <Text style={styles.showAllLabel}>Show all</Text>
    </PressableScale>
  );
}

export function SkeletonRows({ label }: { label: string }) {
  return (
    <View accessible accessibilityLabel={label}>
      {SKELETON_ROWS.map((width) => (
        <View key={width} style={styles.skeleton}>
          <View style={styles.skeletonGlyph} />
          <View style={styles.skeletonText}>
            <View style={[styles.skeletonLine, { width: `${width * 100}%` }]} />
            <View style={[styles.skeletonLine, styles.skeletonNote]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function UnreachableRow() {
  return <Text style={styles.unreachable}>Shown when the machine is back online</Text>;
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 29,
    paddingTop: space.xl,
    paddingBottom: 9,
    paddingLeft: space.page,
    paddingRight: space.sm,
  },
  firstHeading: { paddingTop: 0 },
  title: { flex: 1, ...type.body, lineHeight: 20, color: colors.soft, fontWeight: "500" },
  skip: {
    minHeight: TOUCH_TARGET,
    justifyContent: "center",
    marginVertical: -14,
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
  },
  skipLabel: { ...type.body, color: colors.soft },
  showAll: { minHeight: TOUCH_TARGET, justifyContent: "center", paddingLeft: TITLE_INDENT, paddingRight: space.page },
  showAllLabel: { ...type.body, color: colors.soft },
  skeleton: { flexDirection: "row", gap: 13, minHeight: 61, alignItems: "center", paddingHorizontal: space.page },
  skeletonGlyph: { width: GLYPH_COLUMN - 8, height: GLYPH_COLUMN - 8, margin: 4, borderRadius: radii.pill, backgroundColor: colors.raised },
  skeletonText: { flex: 1, gap: space.sm },
  skeletonLine: { height: LINE_HEIGHT, borderRadius: LINE_HEIGHT / 2, backgroundColor: colors.raised },
  skeletonNote: { width: "34%", opacity: 0.6 },
  unreachable: { ...type.label, color: colors.soft, paddingVertical: space.sm, paddingLeft: TITLE_INDENT, paddingRight: space.page },
});
