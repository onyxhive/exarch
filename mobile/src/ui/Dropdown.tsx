import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "./theme";

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

interface DropdownProps<T extends string> {
  label: string;
  value: T;
  options: readonly DropdownOption<T>[];
  onChange: (value: T) => void;
}

export function Dropdown<T extends string>({ label, value, options, onChange }: DropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  function choose(next: T) {
    setIsOpen(false);
    onChange(next);
  }

  return (
    <>
      <Pressable
        style={styles.trigger}
        onPress={() => setIsOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? value}`}
      >
        <Text style={styles.triggerLabel}>{label}</Text>
        <Text style={styles.triggerValue} numberOfLines={1}>
          {selected?.label ?? value} ▾
        </Text>
      </Pressable>
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={() => setIsOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setIsOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{label}</Text>
            <FlatList
              data={options}
              keyExtractor={(option) => option.value}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.option}
                  onPress={() => choose(item.value)}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: item.value === value }}
                >
                  <Text style={[styles.optionLabel, item.value === value && styles.optionSelected]}>
                    {item.label}
                  </Text>
                  {item.description ? <Text style={styles.optionDescription}>{item.description}</Text> : null}
                </Pressable>
              )}
            />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexShrink: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
  },
  triggerLabel: { color: colors.secondaryLabel, fontSize: 11 },
  triggerValue: { color: colors.foreground, fontSize: 14 },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  sheet: {
    maxHeight: "60%",
    paddingBottom: 32,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sheetTitle: { padding: 16, color: colors.mutedForeground, fontSize: 13 },
  option: { paddingHorizontal: 16, paddingVertical: 12 },
  optionLabel: { color: colors.foreground, fontSize: 16 },
  optionSelected: { color: colors.primary, fontWeight: "600" },
  optionDescription: { marginTop: 2, color: colors.mutedForeground, fontSize: 13 },
});
