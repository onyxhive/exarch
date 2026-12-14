import { Pressable, StyleSheet, Text } from "react-native";
import type { HiveStatus } from "@/hive/client";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL } from "./theme";

interface BannerProps {
  status: HiveStatus;
  error?: string | null;
  onDismiss?: () => void;
}

export function Banner({ status, error, onDismiss }: BannerProps) {
  if (status !== "online") {
    return <Text style={[styles.banner, { color: HIVE_STATUS_COLOR[status] }]}>{HIVE_STATUS_LABEL[status]}</Text>;
  }
  if (!error) return null;
  return (
    <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityHint="Dismisses the error">
      <Text style={[styles.banner, { color: colors.error }]}>{error}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
