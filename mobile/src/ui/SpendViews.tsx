import { Pressable, StyleSheet, Text, View } from "react-native";
import type { UsageReport, UsageWindow } from "@desktop/planUsage";
import {
  formatCost,
  formatTokens,
  SPEND_WINDOW_LABEL,
  SPEND_WINDOWS,
  totalTokens,
  type Spend,
  type SpendWindow,
} from "@desktop/usageCosts";
import type { Reading } from "@/hive/machineHooks";
import { ageNote } from "@/hive/usageReadings";
import { InfoRow } from "./InfoRows";
import { colors, radii, space, TOUCH_TARGET, type } from "./theme";

const WARNING_PERCENT = 80;
const FULL_PERCENT = 100;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

interface WindowPickerProps {
  value: SpendWindow;
  onChange: (window: SpendWindow) => void;
}

export function WindowPicker({ value, onChange }: WindowPickerProps) {
  return (
    <View style={styles.picker} accessibilityRole="tablist">
      {SPEND_WINDOWS.map((window) => {
        const isSelected = window === value;
        return (
          <Pressable
            key={window}
            style={({ pressed }) => [styles.option, isSelected && styles.selected, pressed && styles.pressed]}
            onPress={() => onChange(window)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSelected }}
          >
            <Text style={[styles.optionLabel, isSelected && styles.selectedLabel]}>{SPEND_WINDOW_LABEL[window]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function tokenDetail(spend: Spend): string {
  if (totalTokens(spend) === 0) return "No tokens";
  const cache = spend.cacheReadTokens + spend.cacheWriteTokens;
  const parts = [
    `${formatTokens(totalTokens(spend))} tokens`,
    `${formatTokens(spend.inputTokens)} in`,
    `${formatTokens(spend.outputTokens)} out`,
    `${formatTokens(cache)} cache`,
  ];
  return parts.join(" · ");
}

interface SpendRowProps {
  label: string;
  spend: Spend;
  onPress?: () => void;
}

export function SpendRow({ label, spend, onPress }: SpendRowProps) {
  return <InfoRow label={label} value={formatCost(spend.costUsd)} detail={tokenDetail(spend)} onPress={onPress} />;
}

function resetLabel(resetsAt: number | null, now: number): string | null {
  if (resetsAt === null) return null;
  const minutes = Math.max(0, Math.round((resetsAt - now) / MS_PER_MINUTE));
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < 1) return `resets in ${minutes}m`;
  if (hours < HOURS_PER_DAY) return `resets in ${hours}h ${minutes % MINUTES_PER_HOUR}m`;
  return `resets in ${Math.floor(hours / HOURS_PER_DAY)}d ${hours % HOURS_PER_DAY}h`;
}

function meterColor(utilization: number): string {
  if (utilization >= FULL_PERCENT) return colors.error;
  if (utilization >= WARNING_PERCENT) return colors.warning;
  return colors.mark;
}

function Meter({ label, window, now }: { label: string; window: UsageWindow; now: number }) {
  const percent = Math.round(window.utilization);
  const reset = resetLabel(window.resetsAt, now);
  return (
    <View style={styles.meter}>
      <View style={styles.meterHeading}>
        <Text style={styles.meterLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.meterValue}>{`${percent}%`}</Text>
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: FULL_PERCENT, now: percent }}
      >
        <View
          style={[
            styles.fill,
            {
              width: `${Math.min(window.utilization, FULL_PERCENT)}%`,
              backgroundColor: meterColor(window.utilization),
            },
          ]}
        />
      </View>
      {reset ? <Text style={styles.meterNote}>{reset}</Text> : null}
    </View>
  );
}

export function PlanLimits({ reading, now }: { reading: Reading<UsageReport>; now: number }) {
  if (!reading.data) {
    const note = reading.error ? `Limits unavailable: ${reading.error}` : "Checking plan limits";
    return <Text style={styles.limitsNote}>{note}</Text>;
  }
  const { usage, updatedAt } = reading.data;
  const age = ageNote(updatedAt, now, reading.error !== null);
  if (!usage.hasPlanLimits) return <Text style={styles.limitsNote}>No plan limits on an API-key account</Text>;
  return (
    <View style={styles.limits}>
      {usage.session && <Meter label="Current session" window={usage.session} now={now} />}
      {usage.week && <Meter label="This week, all models" window={usage.week} now={now} />}
      {usage.modelWeeks.map((week) => (
        <Meter key={week.model} label={`This week, ${week.model}`} window={week} now={now} />
      ))}
      {age && <Text style={styles.meterNote}>{age}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: {
    flexDirection: "row",
    padding: 2,
    borderRadius: radii.control,
    backgroundColor: colors.accent,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  option: {
    flex: 1,
    minHeight: TOUCH_TARGET - space.sm,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.control - 2,
  },
  selected: { backgroundColor: colors.message },
  pressed: { opacity: 0.7 },
  optionLabel: { ...type.label, color: colors.secondaryLabel, fontWeight: "500" },
  selectedLabel: { color: colors.foreground },
  limits: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  limitsNote: { ...type.label, color: colors.secondaryLabel, paddingHorizontal: space.lg, paddingBottom: space.md },
  meter: { gap: space.xs },
  meterHeading: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  meterLabel: { flex: 1, ...type.label, color: colors.foreground },
  meterValue: { ...type.label, color: colors.mutedForeground, fontVariant: ["tabular-nums"] },
  track: { height: 4, overflow: "hidden", borderRadius: radii.pill, backgroundColor: colors.input },
  fill: { height: "100%", borderRadius: radii.pill },
  meterNote: { ...type.caption, color: colors.secondaryLabel },
});
