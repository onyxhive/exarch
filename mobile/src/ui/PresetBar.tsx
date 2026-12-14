import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { SessionPreset } from "@desktop/presets";
import { useHiveAction } from "@/hive/connections";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { TextField } from "./TextField";
import { colors, radii, SMALL_ICON_SIZE, sizes, space, type } from "./theme";

const CHIP_HIT_SLOP = { top: 6, bottom: 6, left: 2, right: 2 };
const CHIP_MAX_WIDTH = 200;
const MANAGE_HINT = "Tap to fill the session in. Long press to rename or delete";

type Naming = { kind: "save" } | { kind: "rename"; preset: SessionPreset };

interface PresetBarProps {
  presets: SessionPreset[];
  canSave: boolean;
  savesPrompt: boolean;
  onApply: (preset: SessionPreset) => void;
  onSave: (name: string) => Promise<void>;
  onRename: (preset: SessionPreset, name: string) => Promise<void>;
  onDelete: (preset: SessionPreset) => Promise<void>;
}

interface ChipProps {
  label: string;
  isDisabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

function Chip({ label, isDisabled, onPress, onLongPress }: ChipProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.chip, pressed && styles.pressed, isDisabled && styles.disabled]}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={isDisabled}
      hitSlop={CHIP_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={onLongPress ? MANAGE_HINT : undefined}
      accessibilityState={{ disabled: isDisabled }}
    >
      <Text style={styles.chipLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function SaveChip({ isDisabled, onPress }: { isDisabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.chip, styles.saveChip, pressed && styles.pressed, isDisabled && styles.disabled]}
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={CHIP_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel="Save these picks as a preset"
      accessibilityState={{ disabled: isDisabled }}
    >
      <Icon name="plus" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
      <Text style={styles.saveLabel}>Save preset</Text>
    </Pressable>
  );
}

export function PresetBar(props: PresetBarProps) {
  const { presets, canSave, savesPrompt, onApply } = props;
  const [naming, setNaming] = useState<Naming | null>(null);
  const [name, setName] = useState("");
  const action = useHiveAction();

  function beginSave() {
    setNaming({ kind: "save" });
    setName("");
  }

  function beginRename(preset: SessionPreset) {
    setNaming({ kind: "rename", preset });
    setName(preset.name);
  }

  function confirmDelete(preset: SessionPreset) {
    Alert.alert(`Delete ${preset.name}?`, "The preset is removed from the hive for every device.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void action.run(() => props.onDelete(preset)) },
    ]);
  }

  function manage(preset: SessionPreset) {
    Alert.alert(preset.name, undefined, [
      { text: "Rename", onPress: () => beginRename(preset) },
      { text: "Delete", style: "destructive", onPress: () => confirmDelete(preset) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  function cancelNaming() {
    setNaming(null);
    action.clearError();
  }

  function submitName() {
    if (!naming) return;
    void action.run(async () => {
      if (naming.kind === "rename") await props.onRename(naming.preset, name);
      else await props.onSave(name);
      setNaming(null);
    });
  }

  return (
    <View style={styles.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chips}
      >
        {presets.map((preset) => (
          <Chip
            key={preset.id}
            label={preset.name}
            onPress={() => onApply(preset)}
            onLongPress={() => manage(preset)}
          />
        ))}
        <SaveChip isDisabled={!canSave} onPress={beginSave} />
      </ScrollView>
      {naming && (
        <View style={styles.naming}>
          <TextField
            value={name}
            onChangeText={setName}
            placeholder="Preset name"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={submitName}
            accessibilityLabel={naming.kind === "rename" ? `New name for ${naming.preset.name}` : "Preset name"}
            hint={naming.kind === "save" && savesPrompt ? "The prompt is saved with the preset" : undefined}
          />
          {action.error && <Text style={styles.problem}>{action.error}</Text>}
          <View style={styles.namingActions}>
            <Button label="Cancel" style={styles.namingButton} onPress={cancelNaming} />
            <Button
              label={naming.kind === "rename" ? "Rename" : "Save"}
              tone="primary"
              style={styles.namingButton}
              isDisabled={name.trim() === ""}
              isBusy={action.isBusy}
              onPress={submitName}
            />
          </View>
        </View>
      )}
      {!naming && action.error && <Text style={styles.problem}>{action.error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: space.sm },
  chips: { gap: space.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    maxWidth: CHIP_MAX_WIDTH,
    height: sizes.compactControl,
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.accent,
  },
  saveChip: { borderStyle: "dashed", backgroundColor: "transparent" },
  pressed: { backgroundColor: colors.pressed },
  disabled: { opacity: 0.4 },
  chipLabel: { ...type.label, color: colors.foreground, fontWeight: "500" },
  saveLabel: { ...type.label, color: colors.secondaryLabel },
  naming: { gap: space.sm },
  namingActions: { flexDirection: "row", gap: space.sm },
  namingButton: { flex: 1 },
  problem: { ...type.label, color: colors.error },
});
