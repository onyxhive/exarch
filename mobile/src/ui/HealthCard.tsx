import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { agentsLabel, healthSummary, healthTone, type HealthTone, type MachineHealth } from "@/hive/machineHealth";
import type { Reading } from "@/hive/machineHooks";
import { Dot } from "./Dot";
import { Icon } from "./Icon";
import { colors, radii, SMALL_ICON_SIZE, space, type } from "./theme";

export const HEALTH_TONE_COLOR: Record<HealthTone, string> = {
  ok: colors.success,
  warning: colors.approval,
  critical: colors.error,
};

interface HealthCardProps {
  reading: Reading<MachineHealth>;
  onPress: () => void;
}

function CardBody({ reading }: { reading: Reading<MachineHealth> }) {
  const health = reading.data;
  if (!health) {
    return (
      <>
        {reading.error ? (
          <Dot color={colors.mutedForeground} />
        ) : (
          <ActivityIndicator size="small" color={colors.mutedForeground} />
        )}
        <Text style={[styles.summary, styles.muted]} numberOfLines={2}>
          {reading.error ? "Machine health unavailable" : "Checking this machine"}
        </Text>
      </>
    );
  }
  return (
    <>
      <Dot color={HEALTH_TONE_COLOR[healthTone(health)]} />
      <View style={styles.text}>
        <Text style={styles.summary} numberOfLines={1}>
          {healthSummary(health)}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {`${agentsLabel(health.runningAgents)} · v${health.hiveVersion}`}
        </Text>
      </View>
    </>
  );
}

export function HealthCard({ reading, onPress }: HealthCardProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={reading.data ? `Machine: ${healthSummary(reading.data)}` : "Machine"}
      accessibilityHint="Opens machine health, usage and restart"
    >
      <CardBody reading={reading} />
      <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.mutedForeground} />
    </Pressable>
  );
}

export function HealthLine({ health }: { health: MachineHealth }) {
  return (
    <Text style={styles.line} numberOfLines={1}>
      <Text style={{ color: HEALTH_TONE_COLOR[healthTone(health)] }}>{healthSummary(health)}</Text>
      {health.runningAgents > 0 ? `  ${agentsLabel(health.runningAgents)}` : ""}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  pressed: { backgroundColor: colors.pressed },
  text: { flex: 1, gap: 2 },
  summary: { flex: 1, ...type.body, color: colors.foreground, fontVariant: ["tabular-nums"] },
  muted: { color: colors.mutedForeground },
  detail: { ...type.label, color: colors.secondaryLabel },
  line: { ...type.label, color: colors.secondaryLabel, fontVariant: ["tabular-nums"] },
});
