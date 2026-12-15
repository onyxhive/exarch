import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  describeLastRun,
  describeNextRun,
  describeTiming,
  upcomingFirst,
  type RunOutcome,
  type Schedule,
} from "@desktop/schedules";
import { useHiveAction, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { NEW_SCHEDULE_ID, scheduleProblemOf, useSchedules } from "@/hive/schedules";
import { useWorkspaces } from "@/hive/workspaceList";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { ScheduleSwitch } from "@/ui/ScheduleControls";
import { colors, radii, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

const OUTCOME_COLOR: Record<RunOutcome, string> = {
  started: colors.secondaryLabel,
  skipped: colors.warning,
  failed: colors.error,
};

interface ScheduleRowProps {
  schedule: Schedule;
  projectName: string;
  now: number;
  isLast: boolean;
  isDisabled: boolean;
  onOpen: () => void;
  onSwitch: (isEnabled: boolean) => void;
  onRunNow: () => void;
}

function ScheduleRow({ schedule, projectName, now, isLast, isDisabled, onOpen, onSwitch, onRunNow }: ScheduleRowProps) {
  const timing = `${describeTiming(schedule.timing)} · ${projectName}`;
  const nextRun = describeNextRun(schedule, now);
  return (
    <View style={[styles.row, !isLast && styles.rowDivider]}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${schedule.name}, ${timing}, ${nextRun}`}
        accessibilityHint="Opens the schedule to edit it"
      >
        <Text style={styles.rowTitle} numberOfLines={1}>
          {schedule.name}
        </Text>
        <Text style={styles.rowDetail} numberOfLines={1}>
          {timing}
        </Text>
        <Text style={[styles.rowDetail, schedule.enabled && styles.nextRun]}>{nextRun}</Text>
        {schedule.lastRun && (
          <Text style={[styles.rowDetail, { color: OUTCOME_COLOR[schedule.lastRun.outcome] }]} numberOfLines={2}>
            {describeLastRun(schedule.lastRun, now)}
          </Text>
        )}
      </Pressable>
      <IconButton
        icon="play"
        label={`Run ${schedule.name} now`}
        color={colors.mutedForeground}
        isDisabled={isDisabled}
        onPress={onRunNow}
      />
      <ScheduleSwitch
        label={`${schedule.name} on`}
        value={schedule.enabled}
        isDisabled={isDisabled}
        onChange={onSwitch}
      />
    </View>
  );
}

function openSchedule(hiveId: string, scheduleId: string) {
  router.push({ pathname: "/[hiveId]/schedules/[scheduleId]", params: { hiveId, scheduleId } });
}

function Schedules({ hive, client, connectionId }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { schedules, error } = useSchedules(client);
  const workspaces = useWorkspaces(connectionId, client).workspaces ?? [];
  const action = useHiveAction();
  const [problem, setProblem] = useState<string | null>(null);
  const isDisabled = status !== "online" || action.isBusy;
  const now = useNow();
  const projectNames = new Map(
    workspaces.flatMap((workspace) => workspace.projects).map((project) => [project.id, project.name]),
  );

  function switchSchedule(schedule: Schedule, isEnabled: boolean) {
    void action.run(async () => {
      await client.call<Schedule>("set_schedule_enabled", { scheduleId: schedule.id, enabled: isEnabled });
    });
  }

  function runNow(schedule: Schedule) {
    setProblem(null);
    void action.run(async () => {
      const ran = await client.call<Schedule>("run_schedule", { scheduleId: schedule.id }).catch((failure) => {
        throw new Error(scheduleProblemOf(failure));
      });
      const run = ran.lastRun;
      if (run?.outcome === "started" && run.chatId) {
        router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: run.chatId } });
        return;
      }
      if (run) setProblem(describeLastRun(run, Date.now()));
    });
  }

  function dismiss() {
    action.clearError();
    setProblem(null);
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: "Schedules",
          headerRight: () => (
            <IconButton icon="plus" label="New schedule" onPress={() => openSchedule(hive.id, NEW_SCHEDULE_ID)} />
          ),
        }}
      />
      <Banner status={status} error={error ?? action.error ?? problem} onDismiss={dismiss} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}>
        {schedules === null ? (
          !error && <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading schedules" />
        ) : schedules.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No schedules yet</Text>
            <Text style={styles.hint}>
              A schedule starts a session on its own, like a nightly issue triage or a weekly dependency check.
            </Text>
            <Button label="New schedule" tone="primary" onPress={() => openSchedule(hive.id, NEW_SCHEDULE_ID)} />
          </View>
        ) : (
          <View style={styles.group}>
            {upcomingFirst(schedules).map((schedule, index, ordered) => (
              <ScheduleRow
                key={schedule.id}
                schedule={schedule}
                projectName={projectNames.get(schedule.projectId) ?? "Unknown project"}
                now={now}
                isLast={index === ordered.length - 1}
                isDisabled={isDisabled}
                onOpen={() => openSchedule(hive.id, schedule.id)}
                onSwitch={(isEnabled) => switchSchedule(schedule, isEnabled)}
                onRunNow={() => runNow(schedule)}
              />
            ))}
          </View>
        )}
        <Text style={styles.hint}>Runs follow {hive.name}&apos;s clock, even while this phone is away.</Text>
      </ScrollView>
    </>
  );
}

export default function SchedulesScreen() {
  return <HiveGate render={(connection) => <Schedules {...connection} />} />;
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  row: { flexDirection: "row", alignItems: "center", paddingRight: space.sm },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowMain: { flex: 1, gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md },
  pressed: { backgroundColor: colors.pressed },
  rowTitle: { ...type.body, color: colors.foreground, fontWeight: "500" },
  rowDetail: { ...type.label, color: colors.secondaryLabel },
  nextRun: { color: colors.foreground },
  empty: { gap: space.md, paddingVertical: space.xl },
  emptyTitle: { ...type.title, color: colors.foreground, fontWeight: "600" },
  hint: { ...type.label, color: colors.secondaryLabel },
});
