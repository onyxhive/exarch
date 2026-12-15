import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatOptions } from "@desktop/api";
import { titleFrom } from "@desktop/tasks";
import { cacheKeyOf, clientFor, useHive, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { readCached } from "@/hive/deviceCache";
import { MIN_MACHINES, newGroup, type RunTarget } from "@/hive/fanOut";
import { launchGroup, newGroupId } from "@/hive/fanOutGroups";
import { isStoredRecord, newSessionPicksKey, rememberedPicks } from "@/hive/newSessionPicks";
import { useResolvedOptions } from "@/hive/schedules";
import { useWorkspaces } from "@/hive/workspaceList";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { AgentOptionControls } from "@/ui/AgentOptionControls";
import { Button } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { Dropdown } from "@/ui/Dropdown";
import { ScheduleSwitch } from "@/ui/ScheduleControls";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL, radii, sizes, space, type } from "@/ui/theme";

const NO_PROJECT = "";
const PROMPT_MIN_HEIGHT = 120;

type Plans = Record<string, RunTarget | null>;
type PlanListener = (hiveId: string, target: RunTarget | null) => void;

interface MachineToggleProps {
  hive: SavedHive;
  isPicked: boolean;
  isLast: boolean;
  onToggle: (hiveId: string, isPicked: boolean) => void;
}

function MachineToggle({ hive, isPicked, isLast, onToggle }: MachineToggleProps) {
  const status = useHiveStatus(clientFor(hive));
  const isOnline = status === "online";
  return (
    <View style={[styles.machine, !isLast && styles.divider, !isOnline && !isPicked && styles.dimmed]}>
      <Dot color={HIVE_STATUS_COLOR[status]} />
      <View style={styles.machineText}>
        <Text style={styles.machineName} numberOfLines={1}>
          {hive.name}
        </Text>
        <Text style={[styles.hint, { color: HIVE_STATUS_COLOR[status] }]}>{HIVE_STATUS_LABEL[status]}</Text>
      </View>
      <ScheduleSwitch
        label={`Run on ${hive.name}`}
        value={isPicked}
        isDisabled={!isOnline && !isPicked}
        onChange={(picked) => onToggle(hive.id, picked)}
      />
    </View>
  );
}

function MachinePlanForm({ connection, onPlan }: { connection: HiveConnection; onPlan: PlanListener }) {
  const { hive, client, connectionId } = connection;
  const status = useHiveStatus(client);
  const workspaces = useWorkspaces(connectionId, client).workspaces ?? [];
  const [remembered] = useState(() =>
    rememberedPicks(readCached(newSessionPicksKey(cacheKeyOf(client)), isStoredRecord)),
  );
  const [workspaceId, setWorkspaceId] = useState(remembered.workspaceId);
  const [projectId, setProjectId] = useState(remembered.projectId);
  const [picks, setPicks] = useState<Partial<ChatOptions>>(remembered.options);
  const [extra, setExtra] = useState("");
  const workspace = workspaces.find((candidate) => candidate.id === workspaceId) ?? workspaces[0];
  const projects = workspace?.projects ?? [];
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0];
  const { options, lists, capabilityState } = useResolvedOptions(client, picks, project?.id);
  const isReady = status === "online" && !capabilityState.isLoading && !capabilityState.problem;
  const target: RunTarget | null =
    project && isReady
      ? {
          hiveId: hive.id,
          hiveName: hive.name,
          workspaceId: workspace?.id ?? null,
          projectId: project.id,
          projectName: project.name,
          options,
          extra,
        }
      : null;
  const latestTarget = useRef(target);
  latestTarget.current = target;
  const targetKey = JSON.stringify(target);

  useEffect(() => onPlan(hive.id, latestTarget.current), [hive.id, targetKey, onPlan]);

  function pickWorkspace(id: string) {
    setWorkspaceId(id);
    setProjectId(null);
  }

  return (
    <View style={styles.plan}>
      <Text style={styles.planTitle}>{hive.name}</Text>
      <View style={styles.group}>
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
      <TextField
        value={extra}
        onChangeText={setExtra}
        placeholder={`Extra line for ${hive.name} only (optional)`}
        accessibilityLabel={`Extra line for ${hive.name}`}
      />
      {capabilityState.isLoading && (
        <View style={styles.notice}>
          <ActivityIndicator size="small" color={colors.secondaryLabel} />
          <Text style={styles.hint}>{`Loading models and agents from ${hive.name}`}</Text>
        </View>
      )}
      {capabilityState.problem && <Text style={styles.problem}>{capabilityState.problem}</Text>}
      {!project && workspace && <Text style={styles.problem}>{`${workspace.name} has no projects yet.`}</Text>}
    </View>
  );
}

function PickedMachine({ hiveId, onPlan }: { hiveId: string; onPlan: PlanListener }) {
  const connection = useHive(hiveId);
  if (!connection) return null;
  return <MachinePlanForm key={connection.connectionId} connection={connection} onPlan={onPlan} />;
}

function startHintOf(pickedCount: number, readyCount: number, hasPrompt: boolean): string | null {
  if (pickedCount < MIN_MACHINES) return "Pick at least two connected machines.";
  if (readyCount < pickedCount) return "Waiting for every picked machine to be online with a project.";
  if (!hasPrompt) return "Write the prompt to send.";
  return null;
}

export default function NewFanOutScreen() {
  const hives = useSavedHives();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const [prompt, setPrompt] = useState("");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [plans, setPlans] = useState<Plans>({});
  const picked = hives.filter((hive) => pickedIds.includes(hive.id));
  const targets = picked.flatMap((hive) => {
    const target = plans[hive.id];
    return target ? [target] : [];
  });
  const hasPrompt = prompt.trim() !== "";
  const startHint = startHintOf(picked.length, targets.length, hasPrompt);

  const notePlan = useCallback<PlanListener>((hiveId, target) => {
    setPlans((current) => ({ ...current, [hiveId]: target }));
  }, []);

  function toggle(hiveId: string, isPicked: boolean) {
    setPickedIds((current) => (isPicked ? [...current, hiveId] : current.filter((id) => id !== hiveId)));
    if (!isPicked) setPlans((current) => ({ ...current, [hiveId]: null }));
  }

  function start() {
    if (startHint) return;
    const group = newGroup({ id: newGroupId(), title: titleFrom(prompt), prompt, createdAt: Date.now(), targets });
    launchGroup(group);
    router.replace({ pathname: "/runs/[groupId]", params: { groupId: group.id } });
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: "Run on several machines" }} />
      <ScrollView
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextField
          label="Prompt for every machine"
          value={prompt}
          onChangeText={setPrompt}
          placeholder="What should each machine do?"
          multiline
          minHeight={PROMPT_MIN_HEIGHT}
        />
        <Text style={styles.sectionTitle}>Machines</Text>
        <View style={styles.group}>
          {hives.map((hive, index) => (
            <MachineToggle
              key={hive.id}
              hive={hive}
              isPicked={pickedIds.includes(hive.id)}
              isLast={index === hives.length - 1}
              onToggle={toggle}
            />
          ))}
        </View>
        {picked.map((hive) => (
          <PickedMachine key={hive.id} hiveId={hive.id} onPlan={notePlan} />
        ))}
        {startHint && <Text style={styles.hint}>{startHint}</Text>}
        <Button
          label={picked.length > 0 ? `Start on ${picked.length} machines` : "Start"}
          tone="primary"
          isDisabled={startHint !== null}
          onPress={start}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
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
  sectionTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  machine: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.statusRow,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  dimmed: { opacity: 0.6 },
  machineText: { flex: 1, gap: 2 },
  machineName: { ...type.body, color: colors.foreground, fontWeight: "600" },
  plan: { gap: space.sm },
  planTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  hint: { ...type.label, color: colors.secondaryLabel },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm },
  problem: { ...type.label, color: colors.error },
});
