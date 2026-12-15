import { memo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { SectionId } from "@/hive/board";
import type { HomeSection } from "@/hive/homeSections";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, TOUCH_TARGET, type } from "@/ui/theme";
import { CHROME_FONT_SCALE } from "./layout";

interface FilterRowProps {
  sections: readonly HomeSection[];
  filter: SectionId | null;
  hasRequests: boolean;
  onFilter: (id: SectionId) => void;
}

interface FilterChipProps extends Pick<HomeSection, "id" | "title" | "count"> {
  isPicked: boolean;
  hasSignal: boolean;
  onFilter: (id: SectionId) => void;
}

const PILL_HEIGHT = 32;
const SIGNAL_SIZE = 6;

const FilterChip = memo(function FilterChip({ id, title, count, isPicked, hasSignal, onFilter }: FilterChipProps) {
  const textStyle = [styles.label, isPicked && styles.pickedLabel];
  return (
    <PressableScale
      style={styles.target}
      onPress={() => onFilter(id)}
      accessibilityLabel={`${title}, ${count}`}
      accessibilityHint={isPicked ? "Shows every chat again" : "Shows only these chats"}
      accessibilityState={{ selected: isPicked }}
    >
      <View style={[styles.pill, isPicked && styles.pickedPill]}>
        {hasSignal && <View style={[styles.signal, isPicked && styles.pickedSignal]} />}
        <Text style={textStyle} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {title}
        </Text>
        {id !== "done" && (
          <Text style={[textStyle, styles.count]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
            {count}
          </Text>
        )}
      </View>
    </PressableScale>
  );
});

export function FilterRow({ sections, filter, hasRequests, onFilter }: FilterRowProps) {
  if (sections.length === 0) return null;
  return (
    <ScrollView
      horizontal
      style={styles.row}
      contentContainerStyle={styles.content}
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Show only"
    >
      {sections.map((section) => (
        <FilterChip
          key={section.id}
          id={section.id}
          title={section.title}
          count={section.count}
          isPicked={section.id === filter}
          hasSignal={section.id === "waiting" && hasRequests}
          onFilter={onFilter}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0, flexShrink: 0 },
  content: { gap: 2, paddingHorizontal: 9 },
  target: { minHeight: TOUCH_TARGET - 4, justifyContent: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: PILL_HEIGHT,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    backgroundColor: colors.background,
  },
  pickedPill: { backgroundColor: colors.bright },
  label: { ...type.label, fontSize: 14.5, lineHeight: 20, color: colors.soft, fontWeight: "500" },
  pickedLabel: { color: colors.ink, fontWeight: "600" },
  count: { fontVariant: ["tabular-nums"] },
  signal: { width: SIGNAL_SIZE, height: SIGNAL_SIZE, borderRadius: SIGNAL_SIZE / 2, backgroundColor: colors.call },
  pickedSignal: { backgroundColor: colors.callOnBright },
});
