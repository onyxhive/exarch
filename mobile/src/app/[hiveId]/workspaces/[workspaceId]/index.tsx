import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Project, Workspace } from "@desktop/types";
import { useHiveAction, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/sessionBoard";
import { pickWorkspaceLogo } from "@/hive/workspaceLogo";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, fonts, radii, sizes, space, type } from "@/ui/theme";

interface ProjectRowProps {
  project: Project;
  isLast: boolean;
  isDisabled: boolean;
  onRemove: () => void;
}

function ProjectRow({ project, isLast, isDisabled, onRemove }: ProjectRowProps) {
  return (
    <View style={[styles.projectRow, !isLast && styles.rowDivider]}>
      <Icon name="folder" color={colors.mutedForeground} />
      <View style={styles.projectText}>
        <Text style={styles.projectName} numberOfLines={1}>
          {project.name}
        </Text>
        <Text style={styles.projectPath} numberOfLines={1} ellipsizeMode="head">
          {project.path}
        </Text>
      </View>
      <IconButton
        icon="close"
        label={`Remove ${project.name}`}
        color={colors.mutedForeground}
        isDisabled={isDisabled}
        onPress={onRemove}
      />
    </View>
  );
}

interface WorkspaceEditorProps extends HiveConnection {
  workspace: Workspace;
}

function WorkspaceEditor({ hive, client, workspace }: WorkspaceEditorProps) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const logoAction = useHiveAction();
  const nameAction = useHiveAction();
  const projectAction = useHiveAction();
  const [draftName, setDraftName] = useState<string | null>(null);
  const isOnline = status === "online";
  const shownName = draftName ?? workspace.name;
  const canRename = isOnline && shownName.trim() !== "" && shownName.trim() !== workspace.name;
  const workspaceId = workspace.id;

  function chooseLogo() {
    void logoAction.run(async () => {
      const logo = await pickWorkspaceLogo();
      if (logo) await client.call("set_workspace_logo", { workspaceId, logo });
    });
  }

  function removeLogo() {
    void logoAction.run(async () => {
      await client.call("set_workspace_logo", { workspaceId, logo: null });
    });
  }

  function rename() {
    void nameAction.run(async () => {
      await client.call("rename_workspace", { workspaceId, name: shownName.trim() });
      setDraftName(null);
    });
  }

  function removeProject(project: Project) {
    void projectAction.run(async () => {
      await client.call("remove_project", { projectId: project.id });
    });
  }

  function confirmRemoval(project: Project) {
    Alert.alert(
      `Remove ${project.name}?`,
      `Its sessions in ${workspace.name} are removed too. The folder on ${hive.name} stays as it is.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => removeProject(project) },
      ],
    );
  }

  function addProject() {
    router.push({ pathname: "/[hiveId]/workspaces/[workspaceId]/folders", params: { hiveId: hive.id, workspaceId } });
  }

  function dismissErrors() {
    logoAction.clearError();
    nameAction.clearError();
    projectAction.clearError();
  }

  return (
    <>
      <Stack.Screen options={{ title: workspace.name }} />
      <Banner
        status={status}
        error={logoAction.error ?? nameAction.error ?? projectAction.error}
        onDismiss={dismissErrors}
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.logoRow}>
          <WorkspaceMark workspace={workspace} size="large" />
          <View style={styles.logoActions}>
            <Button
              label={workspace.logo ? "Replace logo" : "Choose logo"}
              isDisabled={!isOnline}
              isBusy={logoAction.isBusy}
              onPress={chooseLogo}
            />
            {workspace.logo ? (
              <Button label="Remove logo" tone="danger" isDisabled={!isOnline || logoAction.isBusy} onPress={removeLogo} />
            ) : null}
          </View>
        </View>
        <View style={styles.nameRow}>
          <View style={styles.nameField}>
            <TextField
              label="Name"
              value={shownName}
              onChangeText={setDraftName}
              returnKeyType="done"
              onSubmitEditing={() => {
                if (canRename) rename();
              }}
            />
          </View>
          <Button label="Rename" isDisabled={!canRename} isBusy={nameAction.isBusy} onPress={rename} />
        </View>
        <View style={styles.sectionHeader} accessibilityRole="header">
          <Text style={styles.sectionTitle}>Projects</Text>
          <Text style={styles.sectionCount}>{workspace.projects.length}</Text>
        </View>
        {workspace.projects.length > 0 ? (
          <View style={styles.group}>
            {workspace.projects.map((project, index) => (
              <ProjectRow
                key={project.id}
                project={project}
                isLast={index === workspace.projects.length - 1}
                isDisabled={!isOnline || projectAction.isBusy}
                onRemove={() => confirmRemoval(project)}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.hint}>No projects yet. Add a folder from {hive.name} to start sessions in it.</Text>
        )}
        <Button label="Add project" tone="primary" isDisabled={!isOnline} onPress={addProject} />
      </ScrollView>
    </>
  );
}

function WorkspaceDetail(connection: HiveConnection) {
  const { workspaceId } = useLocalSearchParams<{ workspaceId: string }>();
  const status = useHiveStatus(connection.client);
  const { workspaces, error } = useWorkspaces(connection.connectionId, connection.client);
  const workspace = workspaces?.find((candidate) => candidate.id === workspaceId);
  if (workspace) return <WorkspaceEditor {...connection} workspace={workspace} />;
  return (
    <>
      <Stack.Screen options={{ title: "Workspace" }} />
      <Banner status={status} error={error} />
      {workspaces === null ? (
        <ActivityIndicator style={styles.missing} color={colors.mutedForeground} accessibilityLabel="Loading" />
      ) : (
        <Text style={[styles.hint, styles.missing]}>This workspace is no longer on {connection.hive.name}.</Text>
      )}
    </>
  );
}

export default function WorkspaceScreen() {
  return <HiveGate render={(connection) => <WorkspaceDetail {...connection} />} />;
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  logoRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
  logoActions: { flex: 1, gap: space.sm },
  nameRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  nameField: { flex: 1 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", gap: space.sm, paddingTop: space.sm },
  sectionTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  sectionCount: { ...type.label, color: colors.mutedForeground, fontVariant: ["tabular-nums"] },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingLeft: space.lg,
    paddingRight: space.xs,
  },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  projectText: { flex: 1, gap: 2 },
  projectName: { ...type.body, color: colors.foreground, fontWeight: "500" },
  projectPath: { ...type.caption, fontFamily: fonts.mono, color: colors.secondaryLabel },
  hint: { ...type.label, color: colors.secondaryLabel },
  missing: { padding: space.xl, textAlign: "center" },
});
