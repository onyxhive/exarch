import { useRef, useState, type ComponentRef } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import type { SessionPreset } from "@desktop/presets";
import { useHiveAction } from "@/hive/connections";
import { Button } from "../Button";
import { Icon } from "../Icon";
import { useMenu } from "../Menu";
import { PressableScale } from "../PressableScale";
import { Sheet, SheetOption } from "../Sheet";
import { TextField } from "../TextField";
import { colors, radii, sizes, space, TOUCH_TARGET, type } from "../theme";

type Naming = { readonly kind: "save" } | { readonly kind: "rename"; readonly preset: SessionPreset };

interface PresetSheetProps {
  presets: readonly SessionPreset[];
  isOpen: boolean;
  canSave: boolean;
  onPick: (preset: SessionPreset) => void;
  onSave: (name: string) => Promise<void>;
  onRename: (preset: SessionPreset, name: string) => Promise<void>;
  onDelete: (preset: SessionPreset) => Promise<void>;
  onClose: () => void;
}

interface PresetRowProps {
  preset: SessionPreset;
  onPick: () => void;
  onRename: () => void;
  onDelete: () => void;
}

const ICON_SIZE = 23;
const MORE_SIZE = 22;
const DESCRIPTION_LIMIT = 70;

function shortened(prompt: string | null): string | undefined {
  const line = prompt?.trim().split("\n")[0];
  if (!line) return undefined;
  return line.length > DESCRIPTION_LIMIT ? `${line.slice(0, DESCRIPTION_LIMIT).trimEnd()}…` : line;
}

function PresetRow({ preset, onPick, onRename, onDelete }: PresetRowProps) {
  const menu = useMenu([
    { label: "Rename", icon: "pencil", onPress: onRename },
    { label: "Delete", icon: "trash", isDestructive: true, onPress: onDelete },
  ]);
  return (
    <View style={styles.row}>
      <View style={styles.option}>
        <SheetOption
          label={preset.name}
          description={shortened(preset.prompt)}
          leading={<Icon name="bookmark" size={ICON_SIZE} color={colors.soft} />}
          onPress={onPick}
        />
      </View>
      <PressableScale
        ref={menu.anchor}
        style={styles.more}
        pressedColor={colors.float}
        onPress={menu.open}
        accessibilityLabel={`More for ${preset.name}`}
      >
        <Icon name="more" size={MORE_SIZE} color={colors.soft} />
      </PressableScale>
    </View>
  );
}

export function PresetSheet({
  presets,
  isOpen,
  canSave,
  onPick,
  onSave,
  onRename,
  onDelete,
  onClose,
}: PresetSheetProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [name, setName] = useState("");
  const { isBusy, error, run, clearError } = useHiveAction();

  function beginNaming(next: Naming) {
    setNaming(next);
    setName(next.kind === "rename" ? next.preset.name : "");
  }

  function stopNaming() {
    setNaming(null);
    clearError();
  }

  function close() {
    stopNaming();
    onClose();
  }

  function submitName() {
    if (!naming || name.trim() === "") return;
    void run(async () => {
      if (naming.kind === "rename") await onRename(naming.preset, name.trim());
      else await onSave(name.trim());
      setNaming(null);
    });
  }

  function confirmDelete(preset: SessionPreset) {
    Alert.alert(`Delete ${preset.name}?`, "It is removed from the machine for all your devices.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void run(() => onDelete(preset)) },
    ]);
  }

  return (
    <Sheet title={naming?.kind === "rename" ? "Rename preset" : naming ? "Save as preset" : "Presets"} isOpen={isOpen} onClose={close} scrollableRef={scroller}>
      {naming ? (
        <View style={styles.naming}>
          <TextField
            value={name}
            onChangeText={setName}
            placeholder="Preset name"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={submitName}
            accessibilityLabel="Preset name"
            hint={naming.kind === "save" ? "Keeps the project, the agent choices and what you wrote." : undefined}
          />
          {error && <Text style={styles.problem}>{error}</Text>}
          <View style={styles.buttons}>
            <Button label="Cancel" style={styles.button} onPress={stopNaming} />
            <Button
              label={naming.kind === "rename" ? "Rename" : "Save"}
              tone="primary"
              style={styles.button}
              isDisabled={name.trim() === ""}
              isBusy={isBusy}
              onPress={submitName}
            />
          </View>
        </View>
      ) : (
        <ScrollView ref={scroller}>
          {presets.length === 0 && (
            <Text style={styles.empty}>No presets yet. Save the choices you use often and start from them.</Text>
          )}
          {presets.map((preset) => (
            <PresetRow
              key={preset.id}
              preset={preset}
              onPick={() => {
                close();
                onPick(preset);
              }}
              onRename={() => beginNaming({ kind: "rename", preset })}
              onDelete={() => confirmDelete(preset)}
            />
          ))}
          {canSave && (
            <SheetOption
              label="Save these choices"
              leading={<Icon name="plus" size={ICON_SIZE} color={colors.soft} />}
              onPress={() => beginNaming({ kind: "save" })}
            />
          )}
          {error && <Text style={[styles.problem, styles.listProblem]}>{error}</Text>}
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingRight: space.md },
  option: { flex: 1 },
  more: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  empty: { ...type.body, color: colors.soft, paddingVertical: space.sm, paddingHorizontal: sizes.sheetInset },
  naming: { gap: space.md, paddingTop: space.sm, paddingHorizontal: sizes.sheetInset },
  buttons: { flexDirection: "row", gap: space.sm },
  button: { flex: 1 },
  problem: { ...type.body, color: colors.destructive },
  listProblem: { paddingHorizontal: sizes.sheetInset, paddingVertical: space.sm },
});
