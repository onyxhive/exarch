import { useEffect, useState } from "react";
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clientFor, useHiveStatus } from "@/hive/connections";
import { isSameMachine, machineStateOf, type MachineState, type TailnetMachine } from "@/hive/discovery";
import { MIN_MACHINES } from "@/hive/fanOut";
import { connectFirstHive, refreshMachines, useDiscovery } from "@/hive/machines";
import { useMachineHealth } from "@/hive/machineHooks";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { Button, IconButton } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { HealthLine } from "@/ui/HealthCard";
import { Icon } from "@/ui/Icon";
import { TextField } from "@/ui/TextField";
import { colors, HIVE_STATUS_COLOR, HIVE_STATUS_LABEL, sizes, space, TOUCH_TARGET, type } from "@/ui/theme";

interface HiveFormParams {
  hiveId?: string;
  name?: string;
  address?: string;
  advanced?: string;
}

const OTHER_MACHINE_LABEL: Record<Exclude<MachineState, "hive" | "needsToken">, string> = {
  checking: "Checking",
  noHive: "No hive running",
  offline: "Offline",
};

function openHiveForm(params: HiveFormParams = {}) {
  router.push({ pathname: "/hive-form", params: { ...params } });
}

function shortName(dnsName: string): string {
  return dnsName.split(".")[0];
}

function HiveRow({ hive, refreshCount }: { hive: SavedHive; refreshCount: number }) {
  const client = clientFor(hive);
  const status = useHiveStatus(client);
  const health = useMachineHealth(client);
  const reloadHealth = health.reload;

  useEffect(() => {
    if (refreshCount > 0) reloadHealth();
  }, [refreshCount, reloadHealth]);

  const identity = client.hiveIdentity();
  const version = status === "online" && identity ? identity.version : null;

  return (
    <View style={[styles.rowFrame, status === "offline" && styles.dimmed]}>
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: "/[hiveId]", params: { hiveId: hive.id } })}
        accessibilityRole="button"
        accessibilityHint="Opens this hive's sessions"
      >
        <Dot color={HIVE_STATUS_COLOR[status]} />
        <View style={styles.rowText}>
          <Text style={styles.name} numberOfLines={1}>
            {hive.name}
          </Text>
          <Text style={styles.detail} numberOfLines={1}>
            <Text style={{ color: HIVE_STATUS_COLOR[status] }}>{HIVE_STATUS_LABEL[status]}</Text>
            {`  ${hive.address}`}
            {version ? `  v${version}` : ""}
          </Text>
          {status === "online" && health.data ? <HealthLine health={health.data} /> : null}
        </View>
      </Pressable>
      <IconButton
        icon="pencil"
        label={`Edit ${hive.name}`}
        color={colors.mutedForeground}
        onPress={() => openHiveForm({ hiveId: hive.id })}
      />
    </View>
  );
}

function NeedsTokenRow({ machine }: { machine: TailnetMachine }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => openHiveForm({ name: machine.name, address: machine.dnsName, advanced: "open" })}
      accessibilityRole="button"
      accessibilityHint="Opens advanced options for this hive"
    >
      <Dot color={colors.error} />
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {machine.name}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          <Text style={{ color: colors.error }}>Hive · doesn't recognize this phone</Text>
          {`  ${shortName(machine.dnsName)}`}
        </Text>
      </View>
    </Pressable>
  );
}

function OtherMachineRow({ machine, state }: OtherMachine) {
  return (
    <View style={[styles.machineRow, styles.dimmed]}>
      <Dot color={state === "offline" ? colors.border : colors.mutedForeground} />
      <Text style={styles.machineName} numberOfLines={1}>
        {machine.name}
      </Text>
      <Text style={styles.machineState} numberOfLines={1}>
        {OTHER_MACHINE_LABEL[state]}
      </Text>
    </View>
  );
}

interface OtherMachine {
  machine: TailnetMachine;
  state: keyof typeof OTHER_MACHINE_LABEL;
}

function OtherMachines({ machines }: { machines: OtherMachine[] }) {
  const [isExpanded, setIsExpanded] = useState(false);
  if (machines.length === 0) return null;
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.sectionToggle, pressed && styles.pressed]}
        onPress={() => setIsExpanded((current) => !current)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
      >
        <Text style={styles.sectionTitle}>Other machines</Text>
        <Text style={styles.sectionCount}>{machines.length}</Text>
        <View style={styles.toggleIcon}>
          <Icon name={isExpanded ? "chevronDown" : "chevronRight"} color={colors.mutedForeground} />
        </View>
      </Pressable>
      {isExpanded &&
        machines.map(({ machine, state }) => <OtherMachineRow key={machine.dnsName} machine={machine} state={state} />)}
    </View>
  );
}

function RunOnSeveralRow() {
  return (
    <Pressable
      style={({ pressed }) => [styles.sectionToggle, pressed && styles.pressed]}
      onPress={() => router.push("/runs")}
      accessibilityRole="button"
      accessibilityHint="Sends one prompt to several machines and follows each"
    >
      <Icon name="layers" color={colors.foreground} />
      <Text style={styles.sectionTitle}>Run on several machines</Text>
      <View style={styles.toggleIcon}>
        <Icon name="chevronRight" color={colors.mutedForeground} />
      </View>
    </Pressable>
  );
}

function FirstHive() {
  const [address, setAddress] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canConnect = address.trim() !== "" && !isConnecting;

  async function connect() {
    if (!canConnect) return;
    setIsConnecting(true);
    setProblem(null);
    const result = await connectFirstHive(address);
    setIsConnecting(false);
    if (result === "needsToken") {
      return openHiveForm({ name: shortName(address.trim()), address: address.trim(), advanced: "open" });
    }
    if (result === "noHive") {
      setProblem(`No hive answered at ${address.trim()}. Check that Hive runs there and this phone is on Tailscale.`);
    }
  }

  return (
    <View style={styles.firstHive}>
      <Text style={styles.firstTitle}>Find your hives</Text>
      <TextField
        label="Type the name of any machine running Hive"
        value={address}
        onChangeText={setAddress}
        placeholder="my-macbook"
        hint="Every other hive on your tailnet shows up after this."
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        autoComplete="off"
        returnKeyType="go"
        onSubmitEditing={() => void connect()}
      />
      {problem && (
        <Text style={styles.problem} accessibilityRole="alert">
          {problem}
        </Text>
      )}
      <Button
        label="Connect"
        tone="primary"
        isDisabled={!canConnect}
        isBusy={isConnecting}
        onPress={() => void connect()}
      />
      <Button label="Add manually" onPress={() => openHiveForm()} />
    </View>
  );
}

export default function HivesScreen() {
  const hives = useSavedHives();
  const { machines, probes, isRefreshing } = useDiscovery();
  const insets = useSafeAreaInsets();
  const [refreshCount, setRefreshCount] = useState(0);

  function refresh() {
    setRefreshCount((count) => count + 1);
    void refreshMachines();
  }

  useEffect(() => {
    void refreshMachines();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && void refreshMachines());
    return () => subscription.remove();
  }, []);

  const unsaved = machines
    .filter((machine) => !hives.some((hive) => isSameMachine(hive.address, machine)))
    .map((machine) => ({ machine, state: machineStateOf(machine, probes[machine.dnsName]) }));
  const needsToken = unsaved.filter(({ state }) => state === "needsToken").map(({ machine }) => machine);
  const others = unsaved.flatMap(({ machine, state }): OtherMachine[] =>
    state === "hive" || state === "needsToken" ? [] : [{ machine, state }],
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: "Hives",
          headerRight: () => (
            <View style={styles.headerActions}>
              {hives.length > 0 && (
                <IconButton icon="chart" label="Usage on every machine" onPress={() => router.push("/usage")} />
              )}
              <IconButton icon="plus" label="Add hive" onPress={() => openHiveForm()} />
            </View>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.lg }]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refresh}
            tintColor={colors.mutedForeground}
            colors={[colors.foreground]}
            progressBackgroundColor={colors.card}
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {hives.length === 0 && <FirstHive />}
        {hives.map((hive) => (
          <HiveRow key={hive.id} hive={hive} refreshCount={refreshCount} />
        ))}
        {needsToken.map((machine) => (
          <NeedsTokenRow key={machine.dnsName} machine={machine} />
        ))}
        {hives.length >= MIN_MACHINES && <RunOnSeveralRow />}
        <OtherMachines machines={others} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingTop: space.sm },
  headerActions: { flexDirection: "row" },
  rowFrame: { flexDirection: "row", alignItems: "center", paddingRight: space.xs },
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.pressed },
  dimmed: { opacity: 0.6 },
  rowText: { flex: 1, gap: 2 },
  name: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  detail: { ...type.label, color: colors.secondaryLabel },
  sectionToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET,
    marginTop: space.lg,
    paddingLeft: space.lg,
    paddingRight: space.md,
  },
  sectionTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  sectionCount: { ...type.label, color: colors.mutedForeground, fontVariant: ["tabular-nums"] },
  toggleIcon: { marginLeft: "auto" },
  machineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: space.lg,
  },
  machineName: { ...type.body, flex: 1, color: colors.foreground },
  machineState: { ...type.label, color: colors.secondaryLabel },
  firstHive: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.lg },
  firstTitle: { ...type.headline, color: colors.foreground, fontWeight: "600" },
  problem: { ...type.label, color: colors.error },
});
