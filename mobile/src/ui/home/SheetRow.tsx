import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, type } from "@/ui/theme";
import { StatusDot } from "./StatusDot";

interface SheetRowProps {
  icon: IconName;
  title: string;
  detail?: string;
  isOnline?: boolean;
  isQuiet?: boolean;
  isExpanded?: boolean;
  trailing?: ReactNode;
  accessibilityHint?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}

const ICON_SIZE = 26;
const ICON_STROKE = 1.6;
const ROW_HEIGHT = 56;
const ROW_INSET = 10;

export const sheetRowIcon = {
  center: ROW_INSET + ICON_SIZE / 2,
  clearance: (ROW_HEIGHT - ICON_SIZE) / 2,
};

export function SheetRow({
  icon,
  title,
  detail,
  isOnline,
  isQuiet,
  isExpanded,
  trailing,
  accessibilityHint,
  onPress,
  onLongPress,
}: SheetRowProps) {
  return (
    <PressableScale
      style={styles.row}
      pressedColor={onPress ? colors.sheetRaised : undefined}
      pressedScale={1}
      disabled={!onPress}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      accessibilityHint={accessibilityHint}
      accessibilityState={isExpanded === undefined ? undefined : { expanded: isExpanded }}
    >
      <Icon name={icon} size={ICON_SIZE} strokeWidth={ICON_STROKE} color={isQuiet ? colors.dim : colors.text} />
      <View style={styles.text}>
        <Text style={[styles.title, isQuiet && styles.quietTitle]} numberOfLines={1}>
          {title}
        </Text>
        {detail ? (
          <View style={styles.status}>
            {isOnline !== undefined && <StatusDot isOnline={isOnline} />}
            <Text style={[styles.detail, isQuiet && styles.quiet]} numberOfLines={1}>
              {detail}
            </Text>
          </View>
        ) : null}
      </View>
      {trailing}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: ROW_HEIGHT,
    paddingLeft: ROW_INSET,
    paddingRight: 12,
    borderRadius: radii.card,
  },
  text: { flex: 1 },
  title: { ...type.action, lineHeight: 22, color: colors.bright, fontWeight: "600" },
  quietTitle: { color: colors.dim, fontWeight: "500" },
  status: { flexDirection: "row", alignItems: "center", gap: 7 },
  detail: { flexShrink: 1, ...type.label, lineHeight: 18, color: colors.soft },
  quiet: { color: colors.dim },
});
