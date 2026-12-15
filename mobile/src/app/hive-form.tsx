import { useState } from "react";
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DEFAULT_PORT } from "@/hive/client";
import { disconnect } from "@/hive/connections";
import { newHiveId, removeHive, saveHive, useSavedHives } from "@/hive/savedHives";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { TextField } from "@/ui/TextField";
import { colors, space, TOUCH_TARGET, type } from "@/ui/theme";

export default function HiveFormScreen() {
  const params = useLocalSearchParams<{ hiveId?: string; name?: string; address?: string; advanced?: string }>();
  const existing = useSavedHives().find((hive) => hive.id === params.hiveId);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(existing?.name ?? params.name ?? "");
  const [address, setAddress] = useState(existing?.address ?? params.address ?? "");
  const [token, setToken] = useState(existing?.token ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(Boolean(params.advanced) || token !== "");
  const isComplete = [name, address].every((field) => field.trim() !== "");

  async function save() {
    const hive = { id: existing?.id ?? newHiveId(), name: name.trim(), address: address.trim(), token: token.trim() };
    setIsSaving(true);
    await saveHive(hive);
    router.back();
  }

  function confirmRemove() {
    if (!existing) return;
    Alert.alert(`Remove ${existing.name}?`, "This phone forgets the machine. Nothing on it changes.", [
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
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: existing ? "Edit machine" : "Add machine" }} />
      <ScrollView
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="Mac Studio"
          autoCapitalize="words"
          returnKeyType="next"
        />
        <TextField
          label="Address"
          value={address}
          onChangeText={setAddress}
          placeholder="my-macbook"
          hint={`The machine's Tailscale name. Port ${DEFAULT_PORT} is used if you leave it out.`}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          autoComplete="off"
          returnKeyType="next"
        />
        <Pressable
          style={({ pressed }) => [styles.advanced, pressed && styles.pressed]}
          onPress={() => setIsAdvancedOpen((current) => !current)}
          accessibilityRole="button"
          accessibilityState={{ expanded: isAdvancedOpen }}
        >
          <Text style={styles.advancedLabel}>Advanced</Text>
          <Icon name={isAdvancedOpen ? "chevronDown" : "chevronRight"} color={colors.mutedForeground} />
        </Pressable>
        {isAdvancedOpen && (
          <TextField
            label="Token"
            value={token}
            onChangeText={setToken}
            placeholder="Paste the token"
            hint="Only for a machine that does not recognize this phone through Tailscale. Leave empty otherwise."
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            autoComplete="off"
            returnKeyType="done"
          />
        )}
        <Button
          label={existing ? "Save changes" : "Add machine"}
          tone="primary"
          isDisabled={!isComplete}
          isBusy={isSaving}
          style={styles.save}
          onPress={save}
        />
        {existing && <Button label="Remove machine" tone="danger" onPress={confirmRemove} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { gap: space.lg + space.xs, padding: space.lg },
  save: { marginTop: space.sm },
  advanced: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET,
    marginHorizontal: -space.sm,
    paddingHorizontal: space.sm,
    borderRadius: space.sm,
  },
  advancedLabel: { ...type.label, color: colors.mutedForeground, fontWeight: "500" },
  pressed: { backgroundColor: colors.pressed },
});
