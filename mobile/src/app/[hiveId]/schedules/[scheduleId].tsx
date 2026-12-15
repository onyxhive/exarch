import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatOptions } from "@desktop/api";
import type { SessionPreset } from "@desktop/presets";
import {
  describeLastRun,
  draftOf,
  formOf,
  formProblem,
  NEW_SCHEDULE_FORM,
  REPEAT_UNITS,
  TIMING_KIND_LABELS,
  TIMING_KINDS,
  type RepeatUnit,
  type Schedule,
  type ScheduleForm,
  type TimingKind,
} from "@desktop/schedules";
import type { Workspace } from "@desktop/types";
import { useHiveAction, useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { NEW_SCHEDULE_ID, scheduleProblemOf, useResolvedOptions, useSchedules } from "@/hive/schedules";
import { useWorkspaces } from "@/hive/workspaceList";
import { AgentOptionControls } from "@/ui/AgentOptionControls";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Dropdown } from "@/ui/Dropdown";
import { HiveGate } from "@/ui/HiveGate";
import { DayPicker, SwitchRow } from "@/ui/ScheduleControls";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, space, type } from "@/ui/theme";

const NO_PROJECT = "";
const NO_PRESET = "";
const PROMPT_MIN_HEIGHT = 120;
const KIND_OPTIONS = TIMING_KINDS.map((kind) => ({ value: kind, label: TIMING_KIND_LABELS[kind] }));
const UNIT_OPTIONS = REPEAT_UNITS.map((unit) => ({ value: unit, label: unit === "minutes" ? "Minutes" : "Hours" }));

interface EditorProps {
  connection: HiveConnection;
  saved: Schedule | null;
  workspaces: Workspace[];
}

function workspaceOfProject(workspaces: Workspace[], projectId: string | undefined): string | null {
  const owner = workspaces.find((workspace) => workspace.projects.some((project) => project.id === projectId));
  return owner?.id ?? null;
}

function TimingFields({ form, onChange }: { form: ScheduleForm; onChange: (change: Partial<ScheduleForm>) => void }) {
  switch (form.kind) {
    case "every":
      return (
        <TextField
          label={`Every how many ${form.unit}`}
          value={form.amount}
          onChangeText={(amount) => onChange({ amount })}
          keyboardType="number-pad"
        />
      );
    case "daily":
      return <TextField label="Time (HH:MM)" value={form.time} onChangeText={(time) => onChange({ time })} />;
    case "weekly":
      return (
        <>
          <DayPicker days={form.days} onChange={(days) => onChange({ days })} />
          <TextField label="Time (HH:MM)" value={form.time} onChangeText={(time) => onChange({ time })} />
        </>
      );
    case "once":
      return (
        <TextField
          label="Date and time (YYYY-MM-DD HH:MM)"
          value={form.onceAt}
          placeholder="2026-12-31 09:30"
          onChangeText={(onceAt) => onChange({ onceAt })}
        />
      );
  }
}

function ScheduleEditor({ connection, saved, workspaces }: EditorProps) {
  const { hive, client } = connection;
  const status = useHiveStatus(client);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const presets = useHiveQuery<SessionPreset[]>(client, "list_presets").data ?? [];
  const [form, setForm] = useState<ScheduleForm>(() => (saved ? formOf(saved) : NEW_SCHEDULE_FORM));
  const [workspaceId, setWorkspaceId] = useState(() => workspaceOfProject(workspaces, saved?.projectId));
  const [projectId, setProjectId] = useState<string | null>(saved?.projectId ?? null);
  const [picks, setPicks] = useState<Partial<ChatOptions>>(saved?.options ?? {});
  const saving = useHiveAction();
  const workspace = workspaces.find((candidate) => candidate.id === workspaceId) ?? workspaces[0];
  const projects = workspace?.projects ?? [];
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0];
  const { options, lists, capabilityState } = useResolvedOptions(client, picks, project?.id);
  const problem = formProblem(form) ?? capabilityState.problem;
  const isOnline = status === "online";
  const canSave = Boolean(project) && !problem && isOnline && !saving.isBusy && !capabilityState.isLoading;

  function change(update: Partial<ScheduleForm>) {
    setForm((current) => ({ ...current, ...update }));
  }

  function pickWorkspace(id: string) {
    setWorkspaceId(id);
    setProjectId(null);
  }

  function fillFromPreset(presetId: string) {
    const preset = presets.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    setWorkspaceId(preset.workspaceId);
    setProjectId(preset.projectId);
    setPicks(preset.options);
    setForm((current) => ({ ...current, prompt: preset.prompt ?? current.prompt }));
  }

  function save() {
    if (!project) return;
    const draft = draftOf(form, project.id, options);
    void saving.run(async () => {
      const call = saved
        ? client.call<Schedule>("update_schedule", { scheduleId: saved.id, draft })
        : client.call<Schedule>("create_schedule", { draft });
      await call.catch((failure) => {
        throw new Error(scheduleProblemOf(failure));
      });
      router.back();
    });
  }

  function remove() {
    if (!saved) return;
    Alert.alert(`Delete ${saved.name}?`, "The schedule stops for every device. Sessions it started stay.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void saving.run(async () => {
            await client.call("delete_schedule", { scheduleId: saved.id });
            router.back();
          }),
      },
    ]);
  }

  function openLastSession(chatId: string) {
    router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId } });
  }

  const lastChatId = saved?.lastRun?.chatId;
  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: saved ? saved.name : "New schedule" }} />
      <Banner status={status} error={saving.error} onDismiss={saving.clearError} />
      <ScrollView
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextField
          label="Name"
          value={form.name}
          onChangeText={(name) => change({ name })}
          placeholder="Nightly triage"
        />
        <TextField
          label="Prompt"
          value={form.prompt}
          onChangeText={(prompt) => change({ prompt })}
          placeholder="What should each run do?"
          multiline
          minHeight={PROMPT_MIN_HEIGHT}
        />
        <View style={styles.group}>
          <Dropdown<TimingKind>
            label="Repeats"
            value={form.kind}
            options={KIND_OPTIONS}
            isLast={form.kind !== "every"}
            onChange={(kind) => change({ kind })}
          />
          {form.kind === "every" && (
            <Dropdown<RepeatUnit>
              label="Unit"
              value={form.unit}
              options={UNIT_OPTIONS}
              isLast
              onChange={(unit) => change({ unit })}
            />
          )}
        </View>
        <TimingFields form={form} onChange={change} />
        <Text style={styles.hint}>Times follow {hive.name}&apos;s clock and time zone.</Text>
        <View style={styles.group}>
          {presets.length > 0 && (
            <Dropdown
              label="Fill from preset"
              value={NO_PRESET}
              options={presets.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={fillFromPreset}
            />
          )}
          {workspaces.length > 1 && workspace && (
            <Dropdown
              label="Workspace"
              value={workspace.id}
              options={workspaces.map((candidate) => ({
                value: candidate.id,
                label: candidate.name,
                leading: <WorkspaceMark workspace={candidate} />,
              }))}
              onChange={pickWorkspace}
            />
          )}
          <Dropdown
            label="Project"
            value={project?.id ?? NO_PROJECT}
            options={projects.map(({ id, name, path }) => ({ value: id, label: name, description: path }))}
            onChange={setProjectId}
          />
          <AgentOptionControls
            look="row"
            options={options}
            lists={lists}
            onChange={(pick) => setPicks((current) => ({ ...current, ...pick }))}
          />
        </View>
        <View style={styles.group}>
          <SwitchRow label="On" value={form.enabled} onChange={(enabled) => change({ enabled })} />
          <SwitchRow
            label="Skip a run while the last one is still going"
            value={form.skipIfRunning}
            isLast
            onChange={(skipIfRunning) => change({ skipIfRunning })}
          />
        </View>
        {capabilityState.isLoading && (
          <View style={styles.notice}>
            <ActivityIndicator size="small" color={colors.secondaryLabel} />
            <Text style={styles.hint}>{`Loading models and agents from ${hive.name}`}</Text>
          </View>
        )}
        {problem && <Text style={styles.problem}>{problem}</Text>}
        {saved?.lastRun && <Text style={styles.hint}>{describeLastRun(saved.lastRun, Date.now())}</Text>}
        <Button
          label={saving.isBusy ? "Saving…" : "Save schedule"}
          tone="primary"
          isDisabled={!canSave}
          isBusy={saving.isBusy}
          onPress={save}
        />
        {lastChatId && <Button label="Open last session" onPress={() => openLastSession(lastChatId)} />}
        {saved && <Button label="Delete schedule" tone="danger" isDisabled={!isOnline} onPress={remove} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ScheduleScreenBody({ connection }: { connection: HiveConnection }) {
  const { scheduleId } = useLocalSearchParams<{ scheduleId: string }>();
  const { schedules, error } = useSchedules(connection.client);
  const workspaces = useWorkspaces(connection.connectionId, connection.client).workspaces;
  const isNew = scheduleId === NEW_SCHEDULE_ID;
  const saved = schedules?.find((schedule) => schedule.id === scheduleId) ?? null;
  const isReady = workspaces !== null && (isNew || schedules !== null);
  if (error) return <Text style={styles.missing}>{error}</Text>;
  if (!isReady) {
    return (
      <ActivityIndicator style={styles.loading} color={colors.mutedForeground} accessibilityLabel="Loading schedule" />
    );
  }
  if (!isNew && !saved) return <Text style={styles.missing}>This schedule was deleted.</Text>;
  return (
    <ScheduleEditor key={saved?.id ?? NEW_SCHEDULE_ID} connection={connection} saved={saved} workspaces={workspaces} />
  );
}

export default function ScheduleScreen() {
  return <HiveGate render={(connection) => <ScheduleScreenBody connection={connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { gap: space.lg, padding: space.lg },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  hint: { ...type.label, color: colors.secondaryLabel },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm },
  problem: { ...type.label, color: colors.error },
  missing: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
  loading: { padding: space.xl },
});
