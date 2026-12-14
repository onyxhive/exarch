import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { isRefused, type HiveStatus } from "@/hive/client";
import { IconButton } from "./Button";
import { Dot } from "./Dot";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL, radii, sizes, space, TOUCH_TARGET, type } from "./theme";

interface BannerProps {
  status: HiveStatus;
  error?: string | null;
  onDismiss?: () => void;
  onEditHive?: () => void;
}

const STATUS_DETAIL: Record<HiveStatus, string> = {
  connecting: "Reaching the hive over Tailscale",
  online: "",
  offline: "Check that the Mac is awake and on your tailnet",
  unauthorized: "Edit the hive and paste the current token",
  notAllowed: "This machine doesn't recognize your device",
};

export function Banner({ status, error, onDismiss, onEditHive }: BannerProps) {
  if (status !== "online") {
    const color = HIVE_STATUS_COLOR[status];
    return (
      <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {status === "connecting" ? <ActivityIndicator size="small" color={color} accessibilityLabel="Connecting" /> : <Dot color={color} />}
        <Text style={styles.text}>
          <Text style={[styles.title, { color }]}>{HIVE_STATUS_LABEL[status]}</Text>
          <Text style={styles.detail}>{`  ${STATUS_DETAIL[status]}`}</Text>
        </Text>
        {isRefused(status) && onEditHive && (
          <Pressable
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            onPress={onEditHive}
            accessibilityRole="button"
          >
            <Text style={styles.actionLabel}>{status === "notAllowed" ? "Advanced" : "Edit hive"}</Text>
          </Pressable>
        )}
      </View>
    );
  }
  if (!error) return null;
  return (
    <View style={[styles.banner, styles.errorBanner]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Dot color={colors.error} />
      <Text style={[styles.text, styles.errorText]} selectable>
        {error}
      </Text>
      {onDismiss && <IconButton icon="close" label="Dismiss error" color={colors.mutedForeground} onPress={onDismiss} />}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.statusRow,
    paddingLeft: space.lg,
    paddingRight: space.xs,
    paddingVertical: space.xs,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  errorBanner: { paddingVertical: 0 },
  text: { flex: 1, paddingVertical: space.sm, ...type.label },
  title: { fontWeight: "600" },
  detail: { color: colors.secondaryLabel },
  errorText: { color: colors.error },
  action: {
    minHeight: TOUCH_TARGET,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.control,
  },
  actionPressed: { backgroundColor: colors.pressed },
  actionLabel: { ...type.label, color: colors.foreground, fontWeight: "600" },
});
