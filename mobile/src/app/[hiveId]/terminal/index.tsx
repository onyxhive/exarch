import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Project } from "@desktop/types";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/workspaceList";
import { Banner } from "@/ui/Banner";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { colors, fonts, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "@/ui/theme";

const TITLE = "Open a terminal";

function ProjectRow({ project, onPress }: { project: Project; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open a terminal in ${project.name}`}
    >
      <Icon name="terminal" color={colors.mutedForeground} />
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {project.name}
        </Text>
        <Text style={styles.path} numberOfLines={1} ellipsizeMode="head">
          {project.path}
        </Text>
      </View>
      <Icon name="chevronRight" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
    </Pressable>
  );
}

function ProjectPicker({ hive, client, connectionId }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { workspaces, error } = useWorkspaces(connectionId, client);
  const sections = (workspaces ?? [])
    .filter((workspace) => workspace.projects.length > 0)
    .map((workspace) => ({ key: workspace.id, title: workspace.name, data: workspace.projects }));

  function open(project: Project) {
    router.push({ pathname: "/[hiveId]/terminal/session", params: { hiveId: hive.id, projectId: project.id } });
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: TITLE }} />
      <Banner status={status} error={error} />
      {workspaces === null && (
        <ActivityIndicator
          style={styles.loading}
          color={colors.mutedForeground}
          accessibilityLabel="Loading projects"
        />
      )}
      <SectionList
        sections={sections}
        keyExtractor={(project) => project.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.lg }}
        renderSectionHeader={({ section }) => (
          <Text style={styles.section} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => <ProjectRow project={item} onPress={() => open(item)} />}
        ListEmptyComponent={
          workspaces ? (
            <Text style={styles.empty}>Add a project to a workspace to open a terminal in it.</Text>
          ) : undefined
        }
      />
    </View>
  );
}

export default function TerminalPickerScreen() {
  return <HiveGate render={(connection) => <ProjectPicker {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { marginTop: space.xl },
  section: {
    ...type.label,
    color: colors.secondaryLabel,
    fontWeight: "600",
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.md,
    paddingHorizontal: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.pressed },
  rowText: { flex: 1 },
  name: { ...type.body, color: colors.foreground },
  path: { ...type.caption, fontFamily: fonts.mono, color: colors.mutedForeground },
  empty: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
