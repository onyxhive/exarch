import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, LayoutAnimationConfig, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scopeKey, type Scope } from "@/hive/board";
import { isRefused } from "@/hive/client";
import type { HiveConnection } from "@/hive/connections";
import { workspaceToShow } from "@/hive/lastPlace";
import { healthSummary, healthTone } from "@/hive/machineHealth";
import { useMachineHealth } from "@/hive/machineHooks";
import { machineKindOf } from "@/hive/machineKind";
import { isOldReading } from "@/hive/usageReadings";
import { blockedCount, useScopeCounts } from "@/hive/useScopeCounts";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { useWorkspaces } from "@/hive/workspaceList";
import { HiveClientContext } from "@/ui/HiveClientContext";
import { Icon } from "@/ui/Icon";
import { useMenu } from "@/ui/Menu";
import { timings } from "@/ui/motion";
import { PressableScale } from "@/ui/PressableScale";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, motion, radii, space, TOUCH_TARGET } from "@/ui/theme";
import { useNow } from "@/ui/useNow";
import { openHiveForm, openMachinePage } from "./links";
import { SheetRow, sheetRowIcon } from "./SheetRow";
import { MACHINE_STATUS_LABEL } from "./StatusDot";
import { NewWorkspaceRow, WorkspaceRow } from "./WorkspaceRow";

interface MachineSectionProps {
  connection: HiveConnection;
  system: string | undefined;
  isCurrent: boolean;
  openedWorkspaceId: string | null;
  isUnfolded: boolean | undefined;
  onFold: (isUnfolded: boolean) => void;
  onPick: (workspaceId: string) => void;
  onNewWorkspace: () => void;
  onManage: (workspaceId: string) => void;
  onLeave: (go: () => void) => void;
}

const CHEVRON_SIZE = 22;
const SIGNAL_SIZE = 17;
const BRANCH_LINE = 1;
const BRANCH_INDENT = 36;
const BRANCH_CURVE = space.sm;
const appearing = FadeIn.duration(motion.durations.fadeIn);

function Chevron({ isUp }: { isUp: boolean }) {
  const turn = useAnimatedStyle(() => ({
    transform: [{ rotate: withTiming(isUp ? "180deg" : "0deg", timings.fadeIn) }],
  }));
  return (
    <Animated.View style={turn}>
      <Icon name="chevronDown" size={CHEVRON_SIZE} strokeWidth={2} color={colors.soft} />
    </Animated.View>
  );
}

function Branch({ isLast, children }: { isLast: boolean; children: ReactNode }) {
  return (
    <View style={styles.branch}>
      <View style={[styles.trunk, isLast && styles.lastTrunk]} />
      <View style={styles.elbow} />
      {children}
    </View>
  );
}

export function MachineSection({
  connection,
  system,
  isCurrent,
  openedWorkspaceId,
  isUnfolded,
  onFold,
  onPick,
  onNewWorkspace,
  onManage,
  onLeave,
}: MachineSectionProps) {
  const { hive, client, connectionId } = connection;
  const status = useSettledStatus(client);
  const isOnline = status === "online";
  const health = useMachineHealth(client).data;
  const isStrained = isOnline && health !== null && healthTone(health) === "critical";
  const { workspaces } = useWorkspaces(connectionId, client);
  const currentId = isCurrent ? workspaceToShow({ workspaceId: openedWorkspaceId, listWhenOpened: null }, workspaces) : null;
  const scopes = (workspaces ?? []).map((workspace): Scope => ({ workspaceId: workspace.id, projectId: null }));
  const counts = useScopeCounts(client, scopes);
  const now = useNow();
  const countsIn = (workspaceId: string) => counts.get(scopeKey({ workspaceId, projectId: null }));
  const isShown = isUnfolded ?? (isOnline || status === "connecting" || isCurrent);
  const isBlocked = scopes.some(({ workspaceId }) => {
    const known = workspaceId && countsIn(workspaceId);
    return known && blockedCount(known.counts) > 0;
  });
  const edit = () => onLeave(() => openHiveForm({ hiveId: hive.id }));
  const { anchor, open, openFromLongPress } = useMenu([
    { label: "Health", icon: "pulse", onPress: () => onLeave(() => openMachinePage(hive.id, "machine")) },
    { label: "Usage", icon: "chart", onPress: () => onLeave(() => openMachinePage(hive.id, "usage")) },
    { label: "Schedules", icon: "clock", onPress: () => onLeave(() => openMachinePage(hive.id, "schedules")) },
    { label: "Terminal", icon: "terminal", onPress: () => onLeave(() => openMachinePage(hive.id, "terminal")) },
    { label: "Workspaces", icon: "stack", onPress: () => onLeave(() => openMachinePage(hive.id, "workspaces")) },
    { label: "Edit machine", icon: "pencil", onPress: edit },
  ]);

  return (
    <HiveClientContext value={client}>
      <View style={styles.machine}>
        <View style={styles.header}>
          <SheetRow
            icon={machineKindOf(hive.name, system)}
            title={hive.name}
            detail={isStrained ? healthSummary(health) : MACHINE_STATUS_LABEL[status]}
            isOnline={isOnline}
            isQuiet={!isOnline}
            isExpanded={isShown}
            onPress={() => (isRefused(status) ? edit() : onFold(!isShown))}
            onLongPress={openFromLongPress}
            trailing={
              <>
                {!isShown && isOnline && isBlocked && <StatusGlyph status="permission" size={SIGNAL_SIZE} />}
                <View style={styles.menuSpace} />
                <Chevron isUp={isShown} />
              </>
            }
          />
          <PressableScale
            ref={anchor}
            style={styles.menuButton}
            pressedColor={colors.float}
            onPress={open}
            accessibilityLabel={`${hive.name} actions`}
          >
            <Icon name="more" color={colors.soft} />
          </PressableScale>
        </View>
        <LayoutAnimationConfig skipEntering>
          {isShown && (
            <Animated.View entering={appearing}>
              {workspaces?.map((workspace, index) => {
                const known = countsIn(workspace.id);
                return (
                  <Branch key={workspace.id} isLast={!isOnline && index === workspaces.length - 1}>
                    <WorkspaceRow
                      workspace={workspace}
                      counts={known?.counts}
                      isCurrent={workspace.id === currentId}
                      isOnline={isOnline}
                      hasOldCounts={known !== undefined && isOldReading(known.countedAt, now)}
                      onPress={() => onPick(workspace.id)}
                      onManage={() => onLeave(() => onManage(workspace.id))}
                    />
                  </Branch>
                );
              })}
              {isOnline && (
                <Branch isLast>
                  <NewWorkspaceRow onPress={onNewWorkspace} />
                </Branch>
              )}
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </View>
    </HiveClientContext>
  );
}

const styles = StyleSheet.create({
  machine: { marginTop: space.sm },
  header: { flexDirection: "row" },
  menuSpace: { width: TOUCH_TARGET - 8 },
  branch: { paddingLeft: BRANCH_INDENT },
  trunk: {
    position: "absolute",
    top: space.xs - sheetRowIcon.clearance,
    bottom: 0,
    left: sheetRowIcon.center - BRANCH_LINE / 2,
    width: BRANCH_LINE,
    backgroundColor: colors.floatPressed,
  },
  lastTrunk: { bottom: "50%", marginBottom: BRANCH_CURVE },
  elbow: {
    position: "absolute",
    top: "50%",
    marginTop: -BRANCH_CURVE,
    left: sheetRowIcon.center - BRANCH_LINE / 2,
    width: BRANCH_INDENT - space.xs - sheetRowIcon.center + BRANCH_LINE / 2,
    height: BRANCH_CURVE + BRANCH_LINE,
    borderLeftWidth: BRANCH_LINE,
    borderBottomWidth: BRANCH_LINE,
    borderBottomLeftRadius: BRANCH_CURVE,
    borderColor: colors.floatPressed,
  },
  menuButton: {
    position: "absolute",
    top: 4,
    right: 38,
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
});
