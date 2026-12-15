import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useHiveAction } from "@/hive/connections";
import { Sheet } from "@/ui/Sheet";
import { colors, space, type } from "@/ui/theme";
import { CardButton } from "./CardButton";
import { NameField } from "./NameField";
import { StatusDot } from "./StatusDot";

interface NameFormProps {
  name: string;
  action: string;
  machine?: string;
  onSave: (name: string) => Promise<void>;
}

interface NameSheetProps extends NameFormProps {
  title: string;
  isOpen: boolean;
  onClose: () => void;
}

const MAX_NAME_LENGTH = 60;

function NameForm({ name, action, machine, onSave }: NameFormProps) {
  const [draft, setDraft] = useState(name);
  const { isBusy, error, run } = useHiveAction();
  const typed = draft.trim();
  const canSave = typed !== "" && typed !== name && !isBusy;

  function save() {
    if (canSave) void run(() => onSave(typed));
  }

  return (
    <View style={styles.form}>
      <NameField
        value={draft}
        onChangeText={setDraft}
        placeholder="Name"
        accessibilityLabel="Workspace name"
        autoFocus
        maxLength={MAX_NAME_LENGTH}
        returnKeyType="done"
        onSubmitEditing={save}
      />
      {machine ? (
        <View style={styles.machine}>
          <StatusDot isOnline />
          <Text style={styles.machineName} numberOfLines={1}>
            {machine}
          </Text>
        </View>
      ) : null}
      {error && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <CardButton label={isBusy ? "Saving" : action} isMain isDisabled={!canSave} onPress={save} />
    </View>
  );
}

export function NameSheet({ title, isOpen, onClose, ...form }: NameSheetProps) {
  return (
    <Sheet title={title} isOpen={isOpen} onClose={onClose}>
      <NameForm {...form} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14, paddingTop: space.sm, paddingHorizontal: 14, paddingBottom: space.xs },
  machine: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.sm },
  machineName: { flexShrink: 1, ...type.body, color: colors.soft },
  error: { ...type.body, color: colors.bad, paddingHorizontal: space.sm },
});
