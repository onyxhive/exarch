import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Workspace } from "@desktop/types";
import { useHiveAction, type HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/workspaceList";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { withItemMoved } from "@/hive/workspaceOrder";
import { HiveGate } from "@/ui/HiveGate";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { HomeNotice, type Notice } from "@/ui/home/HomeNotice";
import { openWorkspace } from "@/ui/home/links";
import { NameSheet } from "@/ui/home/NameSheet";
import { SkeletonRows } from "@/ui/home/SectionRows";
import { Icon, type IconName } from "@/ui/Icon";
import { easings } from "@/ui/motion";
import { PressableScale } from "@/ui/PressableScale";
import { RoundButton } from "@/ui/RoundButton";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, motion, radii, shadows, space, TOUCH_TARGET, type } from "@/ui/theme";

interface MoveButtonProps {
  icon: IconName;
  label: string;
  isDisabled: boolean;
  onPress: () => void;
}

interface WorkspaceCardRowProps {
  workspace: Workspace;
  isFirst: boolean;
  isLast: boolean;
  canMove: boolean;
  onOpen: () => void;
  onMove: (offset: number) => void;
}

const UP = -1;
const DOWN = 1;
const moving = LinearTransition.duration(motion.durations.settle).easing(easings.out);

function projectCountLabel(count: number): string {
  return count === 1 ? "1 project" : `${count} projects`;
}

function MoveButton({ icon, label, isDisabled, onPress }: MoveButtonProps) {
  return (
    <PressableScale
      style={[styles.move, isDisabled && styles.disabled]}
      pressedColor={colors.control}
      disabled={isDisabled}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled }}
    >
      <Icon name={icon} color={colors.soft} />
    </PressableScale>
  );
}

function WorkspaceCardRow({ workspace, isFirst, isLast, canMove, onOpen, onMove }: WorkspaceCardRowProps) {
  const projectCount = projectCountLabel(workspace.projects.length);
  return (
    <Animated.View layout={moving} style={styles.row}>
      <PressableScale
        style={styles.open}
        pressedColor={colors.raisedPressed}
        pressedScale={1}
        onPress={onOpen}
        accessibilityLabel={`${workspace.name}, ${projectCount}`}
        accessibilityHint="Opens the workspace"
      >
        <WorkspaceMark workspace={workspace} size="medium" />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {workspace.name}
          </Text>
          <Text style={styles.detail}>{projectCount}</Text>
        </View>
      </PressableScale>
      <MoveButton
        icon="arrowUp"
        label={`Move ${workspace.name} up`}
        isDisabled={isFirst || !canMove}
        onPress={() => onMove(UP)}
      />
      <MoveButton
        icon="arrowDown"
        label={`Move ${workspace.name} down`}
        isDisabled={isLast || !canMove}
        onPress={() => onMove(DOWN)}
      />
    </Animated.View>
  );
}

function Workspaces({ hive, client, connectionId }: HiveConnection) {
  const insets = useSafeAreaInsets();
  const status = useSettledStatus(client);
  const isOnline = status === "online";
  const { workspaces, error } = useWorkspaces(connectionId, client);
  const reordering = useHiveAction();
  const [pendingOrder, setPendingOrder] = useState<Workspace[] | null>(null);
  const [isNaming, setIsNaming] = useState(false);
  const shown = pendingOrder ?? workspaces;

  useEffect(() => setPendingOrder(null), [workspaces]);

  function move(index: number, offset: number) {
    if (!shown) return;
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

  function noticeOf(): Notice | null {
    if (status === "offline") return { title: `${hive.name} is offline`, detail: "This is the saved list", action: null };
    if (reordering.error) {
      return { title: "Not moved", detail: reordering.error, action: { label: "OK", onPress: reordering.clearError } };
    }
    return error ? { title: "Workspaces did not load", detail: error, action: null } : null;
  }

  const notice = noticeOf();

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Workspaces"
        subtitle={hive.name}
        trailing={isOnline && <RoundButton icon="plus" label="New workspace" onPress={() => setIsNaming(true)} />}
      />
      {notice && <HomeNotice notice={notice} />}
      {shown === null && isOnline && <SkeletonRows label="Loading workspaces" />}
      {shown?.length === 0 && (
        <HomeEmpty
          title="No workspaces yet"
          action={isOnline ? { label: "New workspace", onPress: () => setIsNaming(true) } : null}
        />
      )}
      {shown !== null && shown.length > 0 && (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.group}>
            {shown.map((workspace, index) => (
              <WorkspaceCardRow
                key={workspace.id}
                workspace={workspace}
                isFirst={index === 0}
                isLast={index === shown.length - 1}
                canMove={isOnline && !reordering.isBusy}
                onOpen={() => openWorkspace(hive.id, workspace.id)}
                onMove={(offset) => move(index, offset)}
              />
            ))}
          </View>
        </ScrollView>
      )}
      <NameSheet
        title="New workspace"
        name=""
        action="Create"
        machine={hive.name}
        isOpen={isNaming}
        onClose={() => setIsNaming(false)}
        onSave={async (name) => {
          await client.call<Workspace>("create_workspace", { name });
          setIsNaming(false);
        }}
      />
    </View>
  );
}

export default function WorkspacesScreen() {
  return <HiveGate render={(connection) => <Workspaces {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: space.sm, paddingHorizontal: space.gutter },
  group: {
    overflow: "hidden",
    paddingVertical: 6,
    borderRadius: radii.request + 2,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
  },
  row: { flexDirection: "row", alignItems: "center", paddingRight: space.sm },
  open: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    minHeight: 62,
    paddingVertical: space.sm,
    paddingLeft: 14,
    paddingRight: space.sm,
  },
  text: { flex: 1 },
  name: { ...type.rowTitle, color: colors.bright, fontWeight: "600" },
  detail: { ...type.label, color: colors.soft },
  move: {
    width: TOUCH_TARGET - 4,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  disabled: { opacity: 0.35 },
});
