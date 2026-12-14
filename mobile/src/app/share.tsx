import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { colors, sizes, space, type } from "@/ui/theme";

function HiveChoice({ hive, prompt }: { hive: SavedHive; prompt: string }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => router.replace({ pathname: "/[hiveId]/new", params: { hiveId: hive.id, prompt } })}
      accessibilityRole="button"
      accessibilityHint="Starts a new session on this hive with the shared text"
    >
      <Text style={styles.name} numberOfLines={1}>
        {hive.name}
      </Text>
      <Text style={styles.detail} numberOfLines={1}>
        {hive.address}
      </Text>
    </Pressable>
  );
}

export default function ShareToHiveScreen() {
  const { prompt = "" } = useLocalSearchParams<{ prompt?: string }>();
  const hives = useSavedHives();

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Stack.Screen options={{ title: "Share to a hive" }} />
      <Text style={styles.preview} numberOfLines={3}>
        {prompt}
      </Text>
      {hives.map((hive) => (
        <HiveChoice key={hive.id} hive={hive} prompt={prompt} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.sm },
  preview: { ...type.label, color: colors.secondaryLabel, paddingHorizontal: space.lg, paddingBottom: space.md },
  row: { justifyContent: "center", gap: 2, minHeight: sizes.listRow, paddingHorizontal: space.lg },
  pressed: { backgroundColor: colors.pressed },
  name: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  detail: { ...type.label, color: colors.secondaryLabel },
});
