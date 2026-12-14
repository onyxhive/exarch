import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Workspace } from "@desktop/types";
import { useHiveAction, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/sessionBoard";
import { withItemMoved } from "@/hive/workspaceOrder";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, sizes, space, type } from "@/ui/theme";

const UP = -1;
const DOWN = 1;

function projectCountLabel(count: number): string {
  return count === 1 ? "1 project" : `${count} projects`;
}

interface WorkspaceRowProps {
  workspace: Workspace;
  isFirst: boolean;
  isLast: boolean;
  isMoveDisabled: boolean;
  onOpen: () => void;
  onMove: (offset: number) => void;
}

function WorkspaceRow({ workspace, isFirst, isLast, isMoveDisabled, onOpen, onMove }: WorkspaceRowProps) {
  const projectCount = projectCountLabel(workspace.projects.length);
  return (
    <View style={[styles.row, !isLast && styles.rowDivider]}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${workspace.name}, ${projectCount}`}
        accessibilityHint="Opens the workspace"
      >
        <WorkspaceMark workspace={workspace} size="medium" />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {workspace.name}
          </Text>
          <Text style={styles.rowDetail}>{projectCount}</Text>
        </View>
      </Pressable>
      <IconButton
        icon="arrowUp"
        label={`Move ${workspace.name} up`}
        color={colors.mutedForeground}
        isDisabled={isFirst || isMoveDisabled}
        onPress={() => onMove(UP)}
      />
      <IconButton
        icon="arrowDown"
        label={`Move ${workspace.name} down`}
        color={colors.mutedForeground}
        isDisabled={isLast || isMoveDisabled}
        onPress={() => onMove(DOWN)}
      />
    </View>
  );
}

function Workspaces({ hive, client, connectionId }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { workspaces, error } = useWorkspaces(connectionId, client);
  const reordering = useHiveAction();
  const creating = useHiveAction();
  const [pendingOrder, setPendingOrder] = useState<Workspace[] | null>(null);
  const [newName, setNewName] = useState("");
  const shown = pendingOrder ?? workspaces ?? [];
  const isOnline = status === "online";
  const canCreate = isOnline && newName.trim() !== "" && !creating.isBusy;

  useEffect(() => setPendingOrder(null), [workspaces]);

  function open(workspaceId: string) {
    router.push({ pathname: "/[hiveId]/workspaces/[workspaceId]", params: { hiveId: hive.id, workspaceId } });
  }

  function move(index: number, offset: number) {
    const reordered = withItemMoved(shown, index, offset);
    setPendingOrder(reordered);
    void reordering.run(async () => {
      try {
        await client.call("reorder_workspaces", { workspaceIds: reordered.map((workspace) => workspace.id) });
      } catch (failure) {
        setPendingOrder(null);
        throw failure;
      }
    });
  }

  function create() {
    void creating.run(async () => {
      await client.call<Workspace>("create_workspace", { name: newName.trim() });
      setNewName("");
    });
  }

  function dismissErrors() {
    reordering.clearError();
    creating.clearError();
  }

  return (
    <>
      <Stack.Screen options={{ title: "Workspaces" }} />
      <Banner status={status} error={error ?? creating.error ?? reordering.error} onDismiss={dismissErrors} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.createRow}>
          <View style={styles.createField}>
            <TextField
              value={newName}
              onChangeText={setNewName}
              placeholder="New workspace name"
              accessibilityLabel="New workspace name"
              returnKeyType="done"
              onSubmitEditing={() => {
                if (canCreate) create();
              }}
            />
          </View>
          <Button label="Create" tone="primary" isDisabled={!canCreate} isBusy={creating.isBusy} onPress={create} />
        </View>
        {workspaces === null ? (
          <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading workspaces" />
        ) : shown.length === 0 ? (
          <Text style={styles.empty}>No workspaces yet. Name one above to create it.</Text>
        ) : (
          <View style={styles.group}>
            {shown.map((workspace, index) => (
              <WorkspaceRow
                key={workspace.id}
                workspace={workspace}
                isFirst={index === 0}
                isLast={index === shown.length - 1}
                isMoveDisabled={!isOnline || reordering.isBusy}
                onOpen={() => open(workspace.id)}
                onMove={(offset) => move(index, offset)}
              />
            ))}
          </View>
        )}
        <Text style={styles.hint}>Changes here show up on every device connected to {hive.name}.</Text>
      </ScrollView>
    </>
  );
}

export default function WorkspacesScreen() {
  return <HiveGate render={(connection) => <Workspaces {...connection} />} />;
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  createRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  createField: { flex: 1 },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  row: { flexDirection: "row", alignItems: "center", paddingRight: space.xs },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingHorizontal: space.lg,
  },
  pressed: { backgroundColor: colors.pressed },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { ...type.body, color: colors.foreground, fontWeight: "500" },
  rowDetail: { ...type.label, color: colors.secondaryLabel },
  hint: { ...type.label, color: colors.secondaryLabel },
  empty: { ...type.body, color: colors.mutedForeground },
});
