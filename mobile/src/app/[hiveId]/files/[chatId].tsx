import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { byteSizeLabel, chatTarget, childPath, nameOf, type DirEntry } from "@/hive/projectFiles";
import { Banner } from "@/ui/Banner";
import { HiveGate } from "@/ui/HiveGate";
import { Icon, type IconName } from "@/ui/Icon";
import { colors, fonts, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "@/ui/theme";

const IGNORED_OPACITY = 0.55;
const ROOT_TITLE = "Files";

function iconOf(entry: DirEntry): IconName {
  if (entry.isDir) return "folder";
  return entry.isSecret ? "lock" : "file";
}

function EntryRow({ entry, onPress }: { entry: DirEntry; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, entry.isIgnored && styles.ignored, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={entry.isDir ? `Folder ${entry.name}` : `File ${entry.name}`}
    >
      <Icon name={iconOf(entry)} color={colors.mutedForeground} />
      <Text style={styles.name} numberOfLines={1}>
        {entry.name}
      </Text>
      {entry.isDir ? (
        <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
      ) : (
        <Text style={styles.size}>{byteSizeLabel(entry.size)}</Text>
      )}
    </Pressable>
  );
}

function FolderListing({ hive, client }: HiveConnection) {
  const { chatId, path = "" } = useLocalSearchParams<{ chatId: string; path?: string }>();
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const listing = useHiveQuery<DirEntry[]>(client, "list_dir", { target: chatTarget(chatId), relPath: path });
  const isLoading = listing.data === null && listing.error === null;

  function open(entry: DirEntry) {
    const params = { hiveId: hive.id, chatId, path: childPath(path, entry.name) };
    router.push({ pathname: entry.isDir ? "/[hiveId]/files/[chatId]" : "/[hiveId]/file/[chatId]", params });
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: path === "" ? ROOT_TITLE : nameOf(path) }} />
      <Banner status={status} error={listing.error} />
      {path !== "" && (
        <Text style={styles.location} numberOfLines={1} ellipsizeMode="head">
          {path}
        </Text>
      )}
      {isLoading && (
        <ActivityIndicator
          style={styles.loading}
          color={colors.mutedForeground}
          accessibilityLabel="Loading files"
        />
      )}
      <FlatList
        data={listing.data ?? []}
        keyExtractor={(entry) => entry.name}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.lg }}
        renderItem={({ item }) => <EntryRow entry={item} onPress={() => open(item)} />}
        ListEmptyComponent={listing.data ? <Text style={styles.empty}>This folder is empty.</Text> : undefined}
      />
    </View>
  );
}

export default function FilesScreen() {
  return <HiveGate render={(connection) => <FolderListing {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  location: {
    ...type.label,
    fontFamily: fonts.mono,
    color: colors.mutedForeground,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  loading: { marginTop: space.xl },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.xs,
    paddingHorizontal: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  ignored: { opacity: IGNORED_OPACITY },
  pressed: { backgroundColor: colors.pressed },
  name: { flex: 1, ...type.body, color: colors.foreground },
  size: { ...type.caption, color: colors.secondaryLabel },
  empty: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
