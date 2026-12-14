import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChatChanges } from "@/hive/chatChanges";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { totalsOf, type FileEdits } from "@/hive/editDiff";
import { Banner } from "@/ui/Banner";
import { DiffStat, FileEditRow } from "@/ui/DiffView";
import { HiveGate } from "@/ui/HiveGate";
import { colors, space, type } from "@/ui/theme";

function fileCount(count: number): string {
  return `${count} file${count === 1 ? "" : "s"} changed`;
}

function ChangedFiles({ files, bottomInset }: { files: FileEdits[]; bottomInset: number }) {
  const totals = totalsOf(files);
  const summary = (
    <View style={styles.summary}>
      <Text style={styles.summaryText}>{fileCount(files.length)}</Text>
      <DiffStat added={totals.added} removed={totals.removed} />
    </View>
  );
  return (
    <FlatList
      data={files}
      keyExtractor={(file) => file.path}
      contentContainerStyle={[styles.list, { paddingBottom: bottomInset + space.lg }]}
      ListHeaderComponent={files.length > 0 ? summary : undefined}
      renderItem={({ item }) => <FileEditRow file={item} />}
      ListEmptyComponent={<Text style={styles.empty}>The agent has not edited any files in this session.</Text>}
    />
  );
}

function SessionChanges({ client }: HiveConnection) {
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { files, error } = useChatChanges(client, chatId);
  const isLoading = files === null && error === null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "Changes" }} />
      <Banner status={status} error={error} />
      {isLoading && (
        <ActivityIndicator style={styles.loading} color={colors.mutedForeground} accessibilityLabel="Loading changes" />
      )}
      {files && <ChangedFiles files={files} bottomInset={insets.bottom} />}
    </View>
  );
}

export default function ChangesScreen() {
  return <HiveGate render={(connection) => <SessionChanges {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { marginTop: space.xl },
  list: { gap: space.xs, paddingHorizontal: space.lg, paddingTop: space.md },
  summary: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingBottom: space.sm },
  summaryText: { flex: 1, ...type.label, color: colors.mutedForeground },
  empty: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
