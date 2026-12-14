import { Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { Link, Stack, router } from "expo-router";
import { EMPTY_FEED } from "@desktop/feed";
import { statusSectionsOf, taskLabel } from "@desktop/status";
import { toTask } from "@desktop/tasks";
import type { Task, Workspace } from "@desktop/types";
import { useChats } from "@/hive/chats";
import { useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { Banner } from "@/ui/Banner";
import { Dot } from "@/ui/Dot";
import { HiveGate } from "@/ui/HiveGate";
import { colors, STATUS_COLOR } from "@/ui/theme";

interface SessionCardProps {
  task: Task;
  projectName: string;
  onOpen: () => void;
}

function SessionCard({ task, projectName, onOpen }: SessionCardProps) {
  return (
    <Pressable style={styles.card} onPress={onOpen} accessibilityRole="button">
      <View style={styles.cardTitleRow}>
        <Dot color={STATUS_COLOR[task.status]} />
        <Text style={styles.cardTitle} numberOfLines={2}>
          {task.title}
        </Text>
      </View>
      <Text style={styles.cardDetail} numberOfLines={1}>
        {[projectName, task.branch].filter(Boolean).join(" · ")}
      </Text>
      <Text style={styles.cardDetail} numberOfLines={1}>
        {taskLabel(task)} · {task.elapsed}
      </Text>
    </Pressable>
  );
}

function projectNamesOf(workspaces: Workspace[] | null): Map<string, string> {
  const projects = (workspaces ?? []).flatMap((workspace) => workspace.projects);
  return new Map(projects.map((project) => [project.id, project.name]));
}

function Sessions({ hive, client }: HiveConnection) {
  const status = useHiveStatus(client);
  const { chats, isLoaded, error } = useChats(client);
  const workspaces = useHiveQuery<Workspace[]>(client, "list_workspaces");
  const projectNames = projectNamesOf(workspaces.data);
  const now = Date.now();
  const sections = statusSectionsOf(chats.map((chat) => toTask(chat, EMPTY_FEED, now))).map(({ group, tasks }) => ({
    title: group.title,
    data: tasks,
  }));

  return (
    <>
      <Stack.Screen
        options={{
          title: hive.name,
          headerRight: () => (
            <Link href={{ pathname: "/[hiveId]/new", params: { hiveId: hive.id } }} style={styles.headerAction}>
              New
            </Link>
          ),
        }}
      />
      <Banner status={status} error={error ?? workspaces.error} />
      <SectionList
        sections={sections}
        keyExtractor={(task) => task.id}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle}>
            {section.title} <Text style={styles.sectionCount}>{section.data.length}</Text>
          </Text>
        )}
        renderItem={({ item }) => (
          <SessionCard
            task={item}
            projectName={projectNames.get(item.projectId) ?? ""}
            onOpen={() => router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: item.id } })}
          />
        )}
        ListEmptyComponent={isLoaded ? <Text style={styles.empty}>No sessions yet</Text> : undefined}
      />
    </>
  );
}

export default function SessionsScreen() {
  return <HiveGate render={(connection) => <Sessions {...connection} />} />;
}

const styles = StyleSheet.create({
  list: { gap: 8, padding: 16 },
  headerAction: { color: colors.primary, fontSize: 16 },
  sectionTitle: { marginTop: 8, color: colors.foreground, fontSize: 14, fontWeight: "600" },
  sectionCount: { color: colors.mutedForeground, fontWeight: "400" },
  card: {
    gap: 6,
    padding: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1, color: colors.foreground, fontSize: 15, fontWeight: "500" },
  cardDetail: { color: colors.secondaryLabel, fontSize: 12 },
  empty: { padding: 24, color: colors.mutedForeground, fontSize: 15, textAlign: "center" },
});
