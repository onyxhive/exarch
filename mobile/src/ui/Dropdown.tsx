import { useRef, useState, type ReactNode } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "./Icon";
import { Sheet, SheetOption } from "./Sheet";
import { colors, radii, sizes, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "./theme";

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  leading?: ReactNode;
}

type DropdownLook = "row" | "chip";

interface DropdownProps<T extends string> {
  label: string;
  value: T;
  options: readonly DropdownOption<T>[];
  look?: DropdownLook;
  isLast?: boolean;
  onChange: (value: T) => void;
}

const CHIP_HIT_SLOP = { top: 6, bottom: 6, left: 2, right: 2 };

export function Dropdown<T extends string>({ label, value, options, look = "row", isLast, onChange }: DropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const list = useRef<FlatList<DropdownOption<T>>>(null);
  const selected = options.find((option) => option.value === value);
  const shownValue = selected?.label ?? (value || "None");
  const isEmpty = options.length === 0;

  function choose(next: T) {
    setIsOpen(false);
    onChange(next);
  }

  return (
    <>
      {look === "chip" ? (
        <Pressable
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
          hitSlop={CHIP_HIT_SLOP}
          onPress={() => setIsOpen(true)}
          accessibilityRole="button"
          accessibilityHint="Opens a list of choices"
        >
          <Text style={styles.chipLabel}>{label}</Text>
          {selected?.leading}
          <Text style={styles.chipValue} numberOfLines={1}>
            {shownValue}
          </Text>
          <Icon name="chevronDown" size={SMALL_ICON_SIZE} color={colors.mutedForeground} />
        </Pressable>
      ) : (
        <Pressable
          style={({ pressed }) => [styles.row, !isLast && styles.rowDivider, pressed && styles.pressed]}
          onPress={() => setIsOpen(true)}
          disabled={isEmpty}
          accessibilityRole="button"
          accessibilityHint="Opens a list of choices"
          accessibilityState={{ disabled: isEmpty }}
        >
          <Text style={styles.rowLabel}>{label}</Text>
          <View style={styles.rowValueGroup}>
            {selected?.leading}
            <Text style={styles.rowValue} numberOfLines={1}>
              {shownValue}
            </Text>
          </View>
          {!isEmpty && <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />}
        </Pressable>
      )}
      <Sheet title={label} isOpen={isOpen} onClose={() => setIsOpen(false)} scrollableRef={list}>
        <FlatList
          ref={list}
          data={options}
          keyExtractor={(option) => option.value}
          renderItem={({ item }) => (
            <SheetOption
              label={item.label}
              description={item.description}
              leading={item.leading}
              isSelected={item.value === value}
              onPress={() => choose(item.value)}
            />
          )}
        />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { backgroundColor: colors.pressed },
  chip: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    height: sizes.compactControl,
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.accent,
  },
  chipLabel: { ...type.label, color: colors.secondaryLabel },
  chipValue: { flexShrink: 1, ...type.label, color: colors.foreground, fontWeight: "500" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.xs,
    paddingHorizontal: space.lg,
  },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { ...type.body, color: colors.mutedForeground },
  rowValueGroup: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space.sm },
  rowValue: { flexShrink: 1, ...type.body, color: colors.foreground, fontWeight: "500", textAlign: "right" },
});
