import { useRef, useState, type ComponentRef } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Project, Workspace } from "@desktop/types";
import { scopeKey, type Scope } from "@/hive/board";
import { useHiveAction, type HiveConnection } from "@/hive/connections";
import { shortPath } from "@/hive/folderCrumbs";
import { useWorkspaces } from "@/hive/workspaceList";
import { isOldReading } from "@/hive/usageReadings";
import { useHomeFolder } from "@/hive/useHomeFolder";
import { useScopeCounts } from "@/hive/useScopeCounts";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { pickWorkspaceLogo } from "@/hive/workspaceLogo";
import { ActionSheet, type MenuAction } from "@/ui/ActionSheet";
import { HiveGate } from "@/ui/HiveGate";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { HomeNotice } from "@/ui/home/HomeNotice";
import { openFolders, openNewChat } from "@/ui/home/links";
import { NameSheet } from "@/ui/home/NameSheet";
import { PageHeader } from "@/ui/home/PageHeader";
import { ProjectRow } from "@/ui/home/ProjectRow";
import { SkeletonRows } from "@/ui/home/SectionRows";
import { MACHINE_STATUS_LABEL, StatusDot } from "@/ui/home/StatusDot";
import { useMenu } from "@/ui/Menu";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, shadows, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

interface WorkspaceViewProps extends HiveConnection {
  workspace: Workspace;
}

interface ProjectMenu {
  readonly project: Project;
  readonly isOpen: boolean;
}

const LIST_RADIUS = radii.request + 2;

function WorkspaceView({ hive, client, workspace }: WorkspaceViewProps) {
  const { fresh } = useLocalSearchParams<{ fresh?: string }>();
  const insets = useSafeAreaInsets();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const status = useSettledStatus(client);
  const isOnline = status === "online";
  const home = useHomeFolder(client);
  const { error, clearError, run } = useHiveAction();
  const [isRenaming, setIsRenaming] = useState(false);
  const [projectMenu, setProjectMenu] = useState<ProjectMenu | null>(null);
  const workspaceId = workspace.id;
  const scopes = workspace.projects.map((project): Scope => ({ workspaceId, projectId: project.id }));
  const counts = useScopeCounts(client, scopes);
  const now = useNow();

  function changeLogo() {
    void run(async () => {
      const logo = await pickWorkspaceLogo();
      if (logo) await client.call("set_workspace_logo", { workspaceId, logo });
    });
  }

  function removeLogo() {
    void run(async () => {
      await client.call("set_workspace_logo", { workspaceId, logo: null });
    });
  }

  function confirmRemoval(project: Project) {
    Alert.alert(
      `Remove ${project.name}?`,
      `Its chats in ${workspace.name} are removed too. The folder on ${hive.name} stays as it is.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await client.call("remove_project", { projectId: project.id });
            }),
        },
      ],
    );
  }

  const menu = useMenu([
    { label: "Rename", icon: "pencil", onPress: () => setIsRenaming(true) },
    { label: workspace.logo ? "Change logo" : "Add logo", icon: "image", onPress: changeLogo },
    ...(workspace.logo
      ? [{ label: "Remove logo", icon: "trash", isDestructive: true, onPress: removeLogo } as const]
      : []),
  ]);

  const projectActions = (project: Project): MenuAction[] => [
    {
      label: "New chat here",
      icon: "plus",
      onPress: () => openNewChat(hive.id, { workspaceId, projectId: project.id }),
    },
    ...(isOnline
      ? [
          {
            label: "Remove from workspace",
            icon: "trash",
            isDestructive: true,
            onPress: () => confirmRemoval(project),
          } as const,
        ]
      : []),
  ];

  const addProject = () => openFolders(hive.id, workspaceId, "workspace");

  return (
    <View style={styles.screen}>
      <PageHeader
        buttons={
          isOnline
            ? [
                { icon: "plus", label: "Add project", onPress: addProject },
                { ref: menu.anchor, icon: "more", label: "Workspace actions", onPress: menu.open },
              ]
            : []
        }
      />
      {error && (
        <HomeNotice notice={{ title: "Not saved", detail: error, action: { label: "OK", onPress: clearError } }} />
      )}
      <ScrollView
        ref={page}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <WorkspaceMark workspace={workspace} size="large" />
          <View style={styles.headingText}>
            <Text style={styles.name} numberOfLines={2} accessibilityRole="header">
              {workspace.name}
            </Text>
            <View style={styles.machine}>
              <StatusDot isOnline={isOnline} />
              <Text style={styles.machineName} numberOfLines={1}>
                {isOnline || status === "connecting" ? hive.name : `${hive.name} · ${MACHINE_STATUS_LABEL[status]}`}
              </Text>
            </View>
          </View>
        </View>
        {workspace.projects.length > 0 ? (
          <View style={styles.projects}>
            {workspace.projects.map((project) => {
              const known = isOnline ? counts.get(scopeKey({ workspaceId, projectId: project.id })) : undefined;
              return (
                <ProjectRow
                  key={project.id}
                  project={project}
                  path={shortPath(project.path, home)}
                  counts={known?.counts}
                  hasOldCounts={known !== undefined && isOldReading(known.countedAt, now)}
                  isFresh={project.path === fresh}
                  onFresh={() => page.current?.scrollToEnd({ animated: false })}
                  onPress={() => setProjectMenu({ project, isOpen: true })}
                />
              );
            })}
          </View>
        ) : (
          <HomeEmpty
            title="No projects yet"
            detail={`A project is a folder on ${hive.name}.`}
            action={isOnline ? { label: "Add project", onPress: addProject } : null}
          />
        )}
      </ScrollView>
      <ActionSheet
        title={projectMenu?.project.name}
        isOpen={projectMenu?.isOpen ?? false}
        onClose={() => setProjectMenu((current) => current && { ...current, isOpen: false })}
        actions={projectMenu ? projectActions(projectMenu.project) : []}
      />
      <NameSheet
        title="Rename workspace"
        name={workspace.name}
        action="Save"
        isOpen={isRenaming}
        onClose={() => setIsRenaming(false)}
        onSave={async (name) => {
          await client.call("rename_workspace", { workspaceId, name });
          setIsRenaming(false);
        }}
      />
    </View>
  );
}

function WorkspaceDetail(connection: HiveConnection) {
  const { workspaceId } = useLocalSearchParams<{ workspaceId: string }>();
  const status = useSettledStatus(connection.client);
  const { workspaces, error } = useWorkspaces(connection.connectionId, connection.client);
  const workspace = workspaces?.find((candidate) => candidate.id === workspaceId);
  if (workspace) return <WorkspaceView {...connection} workspace={workspace} />;
  return (
    <View style={styles.screen}>
      <PageHeader buttons={[]} />
      {error && <HomeNotice notice={{ title: "Workspaces did not load", detail: error, action: null }} />}
      {workspaces === null && status !== "offline" && <SkeletonRows label="Loading the workspace" />}
      {workspaces === null && status === "offline" && <HomeEmpty title={`${connection.hive.name} is offline`} />}
      {workspaces !== null && <HomeEmpty title={`This workspace is no longer on ${connection.hive.name}`} />}
    </View>
  );
}

export default function WorkspaceScreen() {
  return <HiveGate render={(connection) => <WorkspaceDetail {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 17,
    paddingTop: 6,
    paddingBottom: space.xl,
    paddingHorizontal: 22,
  },
  headingText: { flex: 1 },
  name: { ...type.pageTitle, color: colors.bright },
  machine: { flexDirection: "row", alignItems: "center", gap: 7 },
  machineName: { flexShrink: 1, ...type.body, color: colors.soft },
  projects: {
    marginHorizontal: space.gutter,
    borderRadius: LIST_RADIUS,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
    paddingVertical: 6,
    overflow: "hidden",
  },
});
