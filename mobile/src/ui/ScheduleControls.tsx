import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { DAY_LABELS, SCHEDULE_DAYS, toggledDay, type ScheduleDay } from "@desktop/schedules";
import { colors, radii, sizes, space, TOUCH_TARGET, type } from "./theme";

interface SwitchRowProps {
  label: string;
  value: boolean;
  isDisabled?: boolean;
  isLast?: boolean;
  onChange: (value: boolean) => void;
}

export function SwitchRow({ label, value, isDisabled, isLast, onChange }: SwitchRowProps) {
  return (
    <View style={[styles.row, !isLast && styles.rowDivider]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <ScheduleSwitch label={label} value={value} isDisabled={isDisabled} onChange={onChange} />
    </View>
  );
}

interface ScheduleSwitchProps {
  label: string;
  value: boolean;
  isDisabled?: boolean;
  onChange: (value: boolean) => void;
}

export function ScheduleSwitch({ label, value, isDisabled, onChange }: ScheduleSwitchProps) {
  return (
    <Switch
      value={value}
      disabled={isDisabled}
      onValueChange={onChange}
      trackColor={{ false: colors.input, true: colors.primary }}
      thumbColor={value ? colors.primaryForeground : colors.foreground}
      accessibilityLabel={label}
    />
  );
}

interface DayPickerProps {
  days: ScheduleDay[];
  onChange: (days: ScheduleDay[]) => void;
}

export function DayPicker({ days, onChange }: DayPickerProps) {
  return (
    <View style={styles.days} accessibilityLabel="Days of the week">
      {SCHEDULE_DAYS.map((day) => {
        const isPicked = days.includes(day);
        return (
          <Pressable
            key={day}
            style={({ pressed }) => [styles.day, isPicked && styles.dayPicked, pressed && styles.pressed]}
            onPress={() => onChange(toggledDay(days, day))}
            accessibilityRole="checkbox"
            accessibilityLabel={DAY_LABELS[day]}
            accessibilityState={{ checked: isPicked }}
          >
            <Text style={[styles.dayLabel, isPicked && styles.dayLabelPicked]}>{DAY_LABELS[day]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.xs,
    paddingHorizontal: space.lg,
  },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { flexShrink: 1, ...type.body, color: colors.mutedForeground },
  days: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  day: {
    minWidth: TOUCH_TARGET,
    height: sizes.compactControl,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.accent,
  },
  dayPicked: { borderColor: colors.primary, backgroundColor: colors.primary },
  pressed: { opacity: 0.8 },
  dayLabel: { ...type.label, color: colors.mutedForeground, fontWeight: "500" },
  dayLabelPicked: { color: colors.primaryForeground },
});
