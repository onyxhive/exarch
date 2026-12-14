import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHiveAction, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useFolderListing } from "@/hive/folders";
import { useWorkspaces } from "@/hive/sessionBoard";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { Icon, type IconName } from "@/ui/Icon";
import { colors, fonts, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "@/ui/theme";

const LOADING_OPACITY = 0.5;

interface FolderRowProps {
  icon: IconName;
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
}

function FolderRow({ icon, label, accessibilityLabel, onPress }: FolderRowProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <Icon name={icon} color={colors.mutedForeground} />
      <Text style={styles.rowLabel} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
    </Pressable>
  );
}

function FolderPicker({ hive, client, connectionId }: HiveConnection) {
  const { workspaceId } = useLocalSearchParams<{ workspaceId: string }>();
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const [path, setPath] = useState<string | null>(null);
  const { listing, isLoading, error } = useFolderListing(client, path);
  const adding = useHiveAction();
  const workspace = useWorkspaces(connectionId, client).workspaces?.find((candidate) => candidate.id === workspaceId);
  const canAdd = status === "online" && listing !== null && !isLoading && error === null;

  function addCurrentFolder() {
    if (!listing) return;
    void adding.run(async () => {
      await client.call("add_project_path", { workspaceId, path: listing.path });
      router.back();
    });
  }

  const parent = listing?.parent ?? null;
  const upRow = parent ? (
    <FolderRow icon="arrowUp" label=".." accessibilityLabel="Up one folder" onPress={() => setPath(parent)} />
  ) : undefined;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "Choose folder" }} />
      <Banner status={status} error={error ?? adding.error} onDismiss={adding.clearError} />
      <View style={styles.location}>
        <Text style={styles.path} numberOfLines={2} ellipsizeMode="head" accessibilityLabel="Current folder">
          {listing?.path ?? `Opening the home folder on ${hive.name}`}
        </Text>
        {isLoading ? <ActivityIndicator size="small" color={colors.mutedForeground} /> : null}
      </View>
      <FlatList
        style={[styles.list, isLoading && styles.loading]}
        data={listing?.folders ?? []}
        keyExtractor={(folder) => folder.path}
        ListHeaderComponent={upRow}
        renderItem={({ item }) => <FolderRow icon="folder" label={item.name} onPress={() => setPath(item.path)} />}
        ListEmptyComponent={listing && !isLoading ? <Text style={styles.empty}>No folders inside this one.</Text> : undefined}
      />
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        {workspace ? <Text style={styles.footerHint}>Adds this folder as a project in {workspace.name}.</Text> : null}
        <Button
          label="Use this folder"
          tone="primary"
          isDisabled={!canAdd}
          isBusy={adding.isBusy}
          onPress={addCurrentFolder}
        />
      </View>
    </View>
  );
}

export default function FolderPickerScreen() {
  return <HiveGate render={(connection) => <FolderPicker {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  location: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  path: { flex: 1, ...type.label, fontFamily: fonts.mono, color: colors.mutedForeground },
  list: { flex: 1 },
  loading: { opacity: LOADING_OPACITY },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.xs,
    paddingHorizontal: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.pressed },
  rowLabel: { flex: 1, ...type.body, color: colors.foreground },
  empty: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
  footer: {
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  footerHint: { ...type.label, color: colors.secondaryLabel },
});
