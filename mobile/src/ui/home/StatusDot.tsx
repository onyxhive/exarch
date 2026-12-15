import { StyleSheet, View } from "react-native";
import type { HiveStatus } from "@/hive/client";
import { colors } from "@/ui/theme";

export const MACHINE_STATUS_LABEL: Record<HiveStatus, string> = {
  connecting: "Connecting",
  online: "Online",
  offline: "Offline",
  restarting: "Restarting",
  unauthorized: "Token not accepted",
  notAllowed: "Does not know this phone",
};

const SIZE = 7;
const RING = 1.5;

export function StatusDot({ isOnline }: { isOnline: boolean }) {
  return <View style={[styles.dot, isOnline ? styles.online : styles.away]} aria-hidden />;
}

const styles = StyleSheet.create({
  dot: { width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  online: { backgroundColor: colors.good },
  away: { borderWidth: RING, borderColor: colors.dim },
});
