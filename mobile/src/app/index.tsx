import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Link, Stack, router } from "expo-router";
import { clientFor, useHiveStatus } from "@/hive/connections";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { Dot } from "@/ui/Dot";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL } from "@/ui/theme";

function HiveRow({ hive }: { hive: SavedHive }) {
  const client = clientFor(hive);
  const status = useHiveStatus(client);
  const identity = client.hiveIdentity();

  return (
    <Pressable
      style={styles.row}
      onPress={() => router.push({ pathname: "/[hiveId]", params: { hiveId: hive.id } })}
      accessibilityRole="button"
    >
      <Dot color={HIVE_STATUS_COLOR[status]} />
      <View style={styles.rowText}>
        <Text style={styles.name}>{hive.name}</Text>
        <Text style={styles.detail} numberOfLines={1}>
          {hive.address} · {HIVE_STATUS_LABEL[status]}
          {identity ? ` · ${identity.name} ${identity.version}` : ""}
        </Text>
      </View>
      <Link href={{ pathname: "/hive-form", params: { hiveId: hive.id } }} style={styles.edit}>
        Edit
      </Link>
    </Pressable>
  );
}

export default function HivesScreen() {
  const hives = useSavedHives();
  return (
    <>
      <Stack.Screen
        options={{
          title: "Hives",
          headerRight: () => (
            <Link href="/hive-form" style={styles.headerAction}>
              Add
            </Link>
          ),
        }}
      />
      <FlatList
        data={hives}
        keyExtractor={(hive) => hive.id}
        renderItem={({ item }) => <HiveRow hive={item} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <Text style={styles.empty}>Add a hive: its Tailscale address and the token from Onyx Hive.</Text>
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  rowText: { flex: 1, gap: 2 },
  name: { color: colors.foreground, fontSize: 16, fontWeight: "600" },
  detail: { color: colors.mutedForeground, fontSize: 13 },
  edit: { color: colors.primary, fontSize: 15, padding: 4 },
  headerAction: { color: colors.primary, fontSize: 16 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 36, backgroundColor: colors.border },
  empty: { padding: 24, color: colors.mutedForeground, fontSize: 15, textAlign: "center" },
});
