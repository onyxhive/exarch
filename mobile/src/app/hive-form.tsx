import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { DEFAULT_PORT } from "@/hive/client";
import { disconnect } from "@/hive/connections";
import { newHiveId, removeHive, saveHive, useSavedHives } from "@/hive/savedHives";
import { colors } from "@/ui/theme";

interface FieldProps {
  label: string;
  value: string;
  placeholder: string;
  isSecret?: boolean;
  onChange: (value: string) => void;
}

function Field({ label, value, placeholder, isSecret, onChange }: FieldProps) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={isSecret}
        accessibilityLabel={label}
      />
    </>
  );
}

export default function HiveFormScreen() {
  const { hiveId } = useLocalSearchParams<{ hiveId?: string }>();
  const existing = useSavedHives().find((hive) => hive.id === hiveId);
  const [name, setName] = useState(existing?.name ?? "");
  const [address, setAddress] = useState(existing?.address ?? "");
  const [token, setToken] = useState(existing?.token ?? "");
  const isComplete = [name, address, token].every((field) => field.trim() !== "");

  async function save() {
    const hive = { id: existing?.id ?? newHiveId(), name: name.trim(), address: address.trim(), token: token.trim() };
    await saveHive(hive);
    router.back();
  }

  function confirmRemove() {
    if (!existing) return;
    Alert.alert(`Remove ${existing.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          disconnect(existing.id);
          await removeHive(existing.id);
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: existing ? "Edit hive" : "Add hive" }} />
      <Field label="Name" value={name} placeholder="Mac studio" onChange={setName} />
      <Field
        label="Address"
        value={address}
        placeholder={`100.x.y.z or mac.tailnet.ts.net (port ${DEFAULT_PORT})`}
        onChange={setAddress}
      />
      <Field label="Token" value={token} placeholder="Bearer token" isSecret onChange={setToken} />
      <Pressable
        style={[styles.save, !isComplete && styles.disabled]}
        disabled={!isComplete}
        onPress={save}
        accessibilityRole="button"
      >
        <Text style={styles.saveLabel}>Save</Text>
      </Pressable>
      {existing && (
        <Pressable style={styles.remove} onPress={confirmRemove} accessibilityRole="button">
          <Text style={styles.removeLabel}>Remove hive</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8, padding: 16 },
  label: { marginTop: 8, color: colors.mutedForeground, fontSize: 13 },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    color: colors.foreground,
    fontSize: 16,
  },
  save: { marginTop: 16, alignItems: "center", padding: 12, borderRadius: 8, backgroundColor: colors.primary },
  saveLabel: { color: colors.primaryForeground, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.4 },
  remove: { alignItems: "center", padding: 12 },
  removeLabel: { color: colors.error, fontSize: 15 },
});
