import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EMPTY_FEED } from "@desktop/feed";
import { STATUS_LABEL, statusSectionsOf, taskLabel } from "@desktop/status";
import { toTask } from "@desktop/tasks";
import type { Task, Workspace } from "@desktop/types";
import { useChats } from "@/hive/chats";
import { useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { colors, radii, SMALL_ICON_SIZE, space, STATUS_COLOR, STATUS_TEXT_COLOR, type } from "@/ui/theme";

interface SessionCardProps {
  task: Task;
  projectName: string;
  onOpen: () => void;
}

function SessionCard({ task, projectName, onOpen }: SessionCardProps) {
  const statusLabel = STATUS_LABEL[task.status];
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={onOpen}
      accessibilityRole="button"
    >
      <View style={styles.cardTitleRow}>
        <View style={styles.dotSlot}>
          <Dot color={STATUS_COLOR[task.status]} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {task.title}
        </Text>
      </View>
      <View style={styles.metaRow}>
        <Text style={[styles.status, { color: STATUS_TEXT_COLOR[task.status] }]}>{statusLabel}</Text>
        <Text style={styles.elapsed}>{task.elapsed}</Text>
      </View>
      {projectName || task.branch ? (
        <View style={styles.metaRow}>
          {projectName ? (
            <View style={styles.metaItem}>
              <Icon name="folder" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
              <Text style={styles.metaText} numberOfLines={1}>
                {projectName}
              </Text>
            </View>
          ) : null}
          {task.branch ? (
            <View style={[styles.metaItem, styles.branch]}>
              <Icon name="branch" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
              <Text style={styles.metaText} numberOfLines={1}>
                {task.branch}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
      <Text style={styles.metaText} numberOfLines={1}>
        {taskLabel(task)}
      </Text>
    </Pressable>
  );
}

function projectNamesOf(workspaces: Workspace[] | null): Map<string, string> {
  const projects = (workspaces ?? []).flatMap((workspace) => workspace.projects);
  return new Map(projects.map((project) => [project.id, project.name]));
}

function openNewSession(hiveId: string) {
  router.push({ pathname: "/[hiveId]/new", params: { hiveId } });
}

function Sessions({ hive, client }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { chats, isLoaded, error } = useChats(client);
  const workspaces = useHiveQuery<Workspace[]>(client, "list_workspaces");
  const projectNames = projectNamesOf(workspaces.data);
  const now = Date.now();
  const sections = statusSectionsOf(chats.map((chat) => toTask(chat, EMPTY_FEED, now))).map(({ group, tasks }) => ({
    title: group.title,
    data: tasks,
  }));

  const emptyState = isLoaded ? (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>No sessions yet</Text>
      <Text style={styles.emptyBody}>Start one here and it shows up on the Mac too.</Text>
      <Button label="New session" tone="primary" style={styles.emptyAction} onPress={() => openNewSession(hive.id)} />
    </View>
  ) : status === "online" ? (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading sessions" />
    </View>
  ) : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: hive.name,
          headerRight: () => <IconButton icon="plus" label="New session" onPress={() => openNewSession(hive.id)} />,
        }}
      />
      <Banner
        status={status}
        error={error ?? workspaces.error}
        onEditHive={() => router.push({ pathname: "/hive-form", params: { hiveId: hive.id, advanced: "open" } })}
      />
      <SectionList
        sections={sections}
        keyExtractor={(task) => task.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xl }]}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader} accessibilityRole="header">
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionCount}>{section.data.length}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <SessionCard
            task={item}
            projectName={projectNames.get(item.projectId) ?? ""}
            onOpen={() => router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: item.id } })}
          />
        )}
        ListEmptyComponent={emptyState}
      />
    </>
  );
}

export default function SessionsScreen() {
  return <HiveGate render={(connection) => <Sessions {...connection} />} />;
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", gap: space.sm, paddingTop: space.lg, paddingBottom: space.xs },
  sectionTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  sectionCount: { ...type.label, color: colors.mutedForeground, fontVariant: ["tabular-nums"] },
  card: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  pressed: { backgroundColor: colors.pressed },
  cardTitleRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  dotSlot: { height: type.body.lineHeight, justifyContent: "center" },
  cardTitle: { flex: 1, ...type.body, color: colors.foreground, fontWeight: "500" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  status: { flex: 1, ...type.label, fontWeight: "500" },
  elapsed: { ...type.label, color: colors.secondaryLabel, fontVariant: ["tabular-nums"] },
  metaItem: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: space.xs },
  branch: { flexShrink: 2 },
  metaText: { flexShrink: 1, ...type.label, color: colors.secondaryLabel },
  empty: { flex: 1, justifyContent: "center", gap: space.sm, paddingBottom: space.xl * 3 },
  emptyTitle: { ...type.title, color: colors.foreground, fontWeight: "600" },
  emptyBody: { ...type.body, color: colors.mutedForeground },
  emptyAction: { alignSelf: "flex-start", marginTop: space.md },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
});
