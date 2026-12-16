import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, shadows, space, type } from "@/ui/theme";

interface CardRowProps {
  icon: IconName;
  label: string;
  detail?: string;
  value?: string;
  isDisabled?: boolean;
  opensPage?: boolean;
  accessibilityHint?: string;
  onPress: () => void;
}

const ICON_SIZE = 24;
const CHEVRON_SIZE = 20;

export function PageCard({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function CardRow({
  icon,
  label,
  detail,
  value,
  isDisabled = false,
  opensPage = false,
  accessibilityHint,
  onPress,
}: CardRowProps) {
  return (
    <PressableScale
      style={[styles.row, isDisabled && styles.disabled]}
      color={colors.raised}
      pressedColor={colors.raisedPressed}
      pressedScale={1}
      disabled={isDisabled}
      onPress={onPress}
      accessibilityLabel={[label, value, detail].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled }}
    >
      <Icon name={icon} size={ICON_SIZE} color={colors.text} />
      <View style={styles.text}>
        <Text style={styles.label}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {opensPage && !isDisabled && <Icon name="chevronRight" size={CHEVRON_SIZE} color={colors.dim} />}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: space.gutter,
    marginBottom: space.md,
    borderRadius: radii.request + 2,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
    paddingVertical: 6,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    minHeight: 58,
    paddingVertical: 9,
    paddingLeft: 18,
    paddingRight: 14,
  },
  disabled: { opacity: 0.45 },
  text: { flex: 1 },
  label: { ...type.rowTitle, color: colors.bright, fontWeight: "600" },
  detail: { ...type.label, color: colors.soft },
  value: { ...type.body, color: colors.soft, fontVariant: ["tabular-nums"] },
});
