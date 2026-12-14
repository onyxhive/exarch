import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { describeTally, type FanOutGroup } from "@/hive/fanOut";
import { forgetGroup, useFanOutGroups } from "@/hive/fanOutGroups";
import { Button, IconButton } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { colors, sizes, space, type } from "@/ui/theme";

const STARTED_AT_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

function openNewGroup() {
  router.push("/runs/new");
}

function confirmForget(group: FanOutGroup) {
  Alert.alert(`Delete ${group.title}?`, "It leaves this list. The sessions stay on each machine.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => forgetGroup(group.id) },
  ]);
}

function GroupRow({ group }: { group: FanOutGroup }) {
  const startedAt = new Date(group.createdAt).toLocaleString(undefined, STARTED_AT_FORMAT);
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => router.push({ pathname: "/runs/[groupId]", params: { groupId: group.id } })}
      onLongPress={() => confirmForget(group)}
      accessibilityRole="button"
      accessibilityHint="Opens how each machine is doing. Long press to delete."
      accessibilityActions={[{ name: "delete", label: "Delete" }]}
      onAccessibilityAction={() => confirmForget(group)}
    >
      <View style={styles.rowText}>
        <Text style={styles.title} numberOfLines={1}>
          {group.title}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {`${describeTally(group)}  ·  ${startedAt}`}
        </Text>
      </View>
      <Icon name="chevronRight" color={colors.mutedForeground} />
    </Pressable>
  );
}

export default function FanOutGroupsScreen() {
  const groups = useFanOutGroups();
  const insets = useSafeAreaInsets();

  return (
    <>
      <Stack.Screen
        options={{
          title: "Several machines",
          headerRight: () => <IconButton icon="plus" label="Run on several machines" onPress={openNewGroup} />,
        }}
      />
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}>
        {groups.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Send one prompt to several machines at once and follow each here.</Text>
            <Button label="Run on several machines" tone="primary" onPress={openNewGroup} />
          </View>
        )}
        {groups.map((group) => (
          <GroupRow key={group.id} group={group} />
        ))}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.pressed },
  rowText: { flex: 1, gap: 2 },
  title: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  detail: { ...type.label, color: colors.secondaryLabel },
  empty: { gap: space.lg, padding: space.xl },
  emptyText: { ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
