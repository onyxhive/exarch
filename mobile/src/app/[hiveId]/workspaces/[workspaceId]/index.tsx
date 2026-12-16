import { useRef, useState, type ComponentRef } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Project, Workspace } from "@desktop/types";
import { scopeKey, type Scope } from "@/hive/board";
import { useHiveAction, type HiveConnection } from "@/hive/connections";
import { shortPath } from "@/hive/folderCrumbs";
import { whenOnline } from "@/hive/onlineWait";
import { loadWorkspaces, useWorkspaces } from "@/hive/workspaceList";
import { isOldReading } from "@/hive/usageReadings";
import { useHomeFolder } from "@/hive/useHomeFolder";
import { useScopeCounts } from "@/hive/useScopeCounts";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { pickWorkspaceLogo } from "@/hive/workspaceLogo";
import { ActionSheet, type MenuAction } from "@/ui/ActionSheet";
import { HiveGate } from "@/ui/HiveGate";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { HomeNotice, type Notice } from "@/ui/home/HomeNotice";
import { openFolders, openMachinePage, openNewChat } from "@/ui/home/links";
import { NameSheet } from "@/ui/home/NameSheet";
import { CardRow, PageCard } from "@/ui/home/PageCard";
import { PageHeader } from "@/ui/home/PageHeader";
import { ProjectRow } from "@/ui/home/ProjectRow";
import { SkeletonRows } from "@/ui/home/SectionRows";
import { WorkspaceIdentity } from "@/ui/home/WorkspaceIdentity";
import { space } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

const RECONNECT_WAIT_MS = 5000;

interface WorkspaceViewProps extends HiveConnection {
  workspace: Workspace;
  place: string | null;
}

interface ProjectMenu {
  readonly project: Project;
  readonly isOpen: boolean;
}

function WorkspaceView({ hive, client, connectionId, workspace, place }: WorkspaceViewProps) {
  const { fresh } = useLocalSearchParams<{ fresh?: string }>();
  const insets = useSafeAreaInsets();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const status = useSettledStatus(client);
  const isOnline = status === "online";
  const home = useHomeFolder(client);
  const { error, clearError, run } = useHiveAction();
  const logoSaving = useHiveAction();
  const [isRenaming, setIsRenaming] = useState(false);
  const [projectMenu, setProjectMenu] = useState<ProjectMenu | null>(null);
  const workspaceId = workspace.id;
  const scopes = workspace.projects.map((project): Scope => ({ workspaceId, projectId: project.id }));
  const counts = useScopeCounts(client, scopes);
  const now = useNow();

  async function change(command: string, args: Record<string, unknown>) {
    await client.call(command, args);
    await loadWorkspaces({ client, connectionId }).catch(() => undefined);
  }

  function changeLogo() {
    void logoSaving.run(async () => {
      const logo = await pickWorkspaceLogo();
      if (!logo) return;
      if (!(await whenOnline(client, RECONNECT_WAIT_MS))) {
        throw new Error(`${hive.name} is offline. Pick the logo again when it is back.`);
      }
      await change("set_workspace_logo", { workspaceId, logo });
    });
  }

  function removeLogo() {
    void logoSaving.run(() => change("set_workspace_logo", { workspaceId, logo: null }));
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
          onPress: () => void run(() => change("remove_project", { projectId: project.id })),
        },
      ],
    );
  }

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

  function noticeOf(): Notice | null {
    const failure = error ?? logoSaving.error;
    if (failure) {
      const dismiss = () => {
        clearError();
        logoSaving.clearError();
      };
      return { title: "Not saved", detail: failure, action: { label: "OK", onPress: dismiss } };
    }
    if (isOnline || status === "connecting") return null;
    return { title: `${hive.name} is offline`, detail: "You can make changes when it is back", action: null };
  }

  const notice = noticeOf();
  const hasProjects = workspace.projects.length > 0;

  return (
    <View style={styles.screen}>
      <PageHeader />
      {notice && <HomeNotice notice={notice} />}
      <ScrollView
        ref={page}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        showsVerticalScrollIndicator={false}
      >
        <WorkspaceIdentity
          workspace={workspace}
          machine={hive.name}
          status={status}
          isSavingLogo={logoSaving.isBusy}
          onRename={() => setIsRenaming(true)}
          onPickLogo={changeLogo}
          onRemoveLogo={removeLogo}
        />
        <PageCard>
          <CardRow
            icon="plus"
            label="Add project"
            detail={hasProjects ? undefined : `No projects yet. Pick a folder on ${hive.name}.`}
            isDisabled={!isOnline}
            accessibilityHint="Opens the folders of the machine"
            onPress={addProject}
          />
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
        </PageCard>
        {place !== null && (
          <PageCard>
            <CardRow
              icon="stack"
              label="Order"
              value={place}
              isDisabled={!isOnline}
              opensPage
              accessibilityHint="Opens the list where workspaces move up and down"
              onPress={() => openMachinePage(hive.id, "workspaces")}
            />
          </PageCard>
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
          await change("rename_workspace", { workspaceId, name });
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
  const index = workspaces?.findIndex((candidate) => candidate.id === workspaceId) ?? -1;
  const workspace = workspaces?.[index];
  if (workspaces && workspace) {
    const place = workspaces.length > 1 ? `${index + 1} of ${workspaces.length}` : null;
    return <WorkspaceView {...connection} workspace={workspace} place={place} />;
  }
  return (
    <View style={styles.screen}>
      <PageHeader />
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
});
