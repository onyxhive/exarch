import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "./Icon";
import { colors, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "./theme";

interface InfoGroupProps {
  title?: string;
  children: ReactNode;
}

interface InfoRowProps {
  label: string;
  value?: string;
  detail?: string | null;
  valueColor?: string;
  leading?: ReactNode;
  accessibilityHint?: string;
  onPress?: () => void;
}

export function InfoGroup({ title, children }: InfoGroupProps) {
  return (
    <View style={styles.section}>
      {title ? (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.group}>{children}</View>
    </View>
  );
}

function RowContent({ label, value, detail, valueColor, leading, onPress }: InfoRowProps) {
  return (
    <>
      {leading}
      <View style={styles.text}>
        <Text style={styles.label} numberOfLines={2}>
          {label}
        </Text>
        {detail ? (
          <Text style={styles.detail} numberOfLines={3}>
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, valueColor ? { color: valueColor } : null]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {onPress ? <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.mutedForeground} /> : null}
    </>
  );
}

export function InfoRow(props: InfoRowProps) {
  const accessibilityLabel = [props.label, props.value, props.detail].filter(Boolean).join(", ");
  if (!props.onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
        <RowContent {...props} />
      </View>
    );
  }
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
    >
      <RowContent {...props} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  title: { ...type.label, color: colors.secondaryLabel, fontWeight: "600", paddingHorizontal: space.xs },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    marginTop: -StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  pressed: { backgroundColor: colors.pressed },
  text: { flex: 1, gap: 2 },
  label: { ...type.body, color: colors.foreground },
  detail: { ...type.label, color: colors.secondaryLabel },
  value: { ...type.body, color: colors.foreground, fontWeight: "500", fontVariant: ["tabular-nums"], flexShrink: 0 },
});
