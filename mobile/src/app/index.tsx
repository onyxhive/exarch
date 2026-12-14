import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clientFor, useHiveStatus } from "@/hive/connections";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { Button, IconButton } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL, sizes, space, type } from "@/ui/theme";

function openHiveForm(hiveId?: string) {
  router.push(hiveId ? { pathname: "/hive-form", params: { hiveId } } : "/hive-form");
}

function HiveRow({ hive }: { hive: SavedHive }) {
  const client = clientFor(hive);
  const status = useHiveStatus(client);
  const identity = client.hiveIdentity();
  const version = status === "online" && identity ? identity.version : null;

  return (
    <View style={styles.rowFrame}>
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: "/[hiveId]", params: { hiveId: hive.id } })}
        accessibilityRole="button"
        accessibilityHint="Opens this hive's sessions"
      >
        <Dot color={HIVE_STATUS_COLOR[status]} />
        <View style={styles.rowText}>
          <Text style={styles.name} numberOfLines={1}>
            {hive.name}
          </Text>
          <Text style={styles.detail} numberOfLines={1}>
            <Text style={{ color: HIVE_STATUS_COLOR[status] }}>{HIVE_STATUS_LABEL[status]}</Text>
            {`  ${hive.address}`}
            {version ? `  v${version}` : ""}
          </Text>
        </View>
      </Pressable>
      <IconButton
        icon="pencil"
        label={`Edit ${hive.name}`}
        color={colors.mutedForeground}
        onPress={() => openHiveForm(hive.id)}
      />
    </View>
  );
}

function NoHives() {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>Connect your Mac</Text>
      <Text style={styles.emptyBody}>
        Turn on Remote access in Onyx Hive settings on your Mac, then add its address and token here.
      </Text>
      <Button label="Add hive" tone="primary" style={styles.emptyAction} onPress={() => openHiveForm()} />
    </View>
  );
}

export default function HivesScreen() {
  const hives = useSavedHives();
  const insets = useSafeAreaInsets();
  return (
    <>
      <Stack.Screen
        options={{
          title: "Hives",
          headerRight: () => <IconButton icon="plus" label="Add hive" onPress={() => openHiveForm()} />,
        }}
      />
      <FlatList
        data={hives}
        keyExtractor={(hive) => hive.id}
        renderItem={({ item }) => <HiveRow hive={item} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={<NoHives />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.sm },
  rowFrame: { flexDirection: "row", alignItems: "center", paddingRight: space.xs },
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.pressed },
  rowText: { flex: 1, gap: 2 },
  name: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  detail: { ...type.label, color: colors.secondaryLabel },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.lg + space.sm + space.md, backgroundColor: colors.border },
  empty: { flex: 1, justifyContent: "center", gap: space.sm, paddingHorizontal: space.xl, paddingBottom: space.xl * 3 },
  emptyTitle: { ...type.title, color: colors.foreground, fontWeight: "600" },
  emptyBody: { ...type.body, color: colors.mutedForeground },
  emptyAction: { alignSelf: "flex-start", marginTop: space.md },
});
