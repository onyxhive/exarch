import { Alert, RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { appVersionLabel } from "@/hive/appUpdates";
import { useHiveAction, useHiveStatus, type HiveConnection } from "@/hive/connections";
import {
  formatBytes,
  formatUptime,
  memoryPercent,
  restartPrompt,
  RESTART_HIVE,
  toneOfPercent,
  volumeUsedPercent,
  type HealthTone,
  type MachineHealth,
  type VolumeRole,
} from "@/hive/machineHealth";
import { useMachineHealth } from "@/hive/machineHooks";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { InfoGroup, InfoRow } from "@/ui/InfoRows";
import { colors, space, type } from "@/ui/theme";

const ROLE_LABEL: Record<VolumeRole, string> = { data: "hive data", projects: "projects" };
const HEALTH_TONE_COLOR: Record<HealthTone, string> = {
  ok: colors.success,
  warning: colors.warning,
  critical: colors.error,
};
const REFRESH_HINT = "Pull down to check again.";

function percentColor(percent: number): string | undefined {
  const tone = toneOfPercent(percent);
  return tone === "ok" ? undefined : HEALTH_TONE_COLOR[tone];
}

function checkedNote(health: MachineHealth | null): string {
  if (!health) return REFRESH_HINT;
  const time = new Date(health.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `Checked ${time}. ${REFRESH_HINT}`;
}

function HealthRows({ health }: { health: MachineHealth }) {
  const load = health.loadAverage;
  const memory = memoryPercent(health);
  return (
    <InfoGroup title="Health">
      <InfoRow
        label="CPU"
        value={`${Math.round(health.cpuPercent)}%`}
        valueColor={percentColor(health.cpuPercent)}
        detail={`Load ${load.one} · ${load.five} · ${load.fifteen}`}
      />
      <InfoRow
        label="Memory"
        value={`${memory}%`}
        valueColor={percentColor(memory)}
        detail={`${formatBytes(health.memory.usedBytes)} of ${formatBytes(health.memory.totalBytes)} used`}
      />
      {health.volumes.map((volume) => {
        const used = volumeUsedPercent(volume);
        const roles = volume.roles.map((role) => ROLE_LABEL[role]).join(" and ");
        return (
          <InfoRow
            key={volume.mountPoint}
            label={`Disk ${volume.mountPoint}`}
            value={`${used}%`}
            valueColor={percentColor(used)}
            detail={`${formatBytes(volume.availableBytes)} free of ${formatBytes(volume.totalBytes)} · ${roles}`}
          />
        );
      })}
      <InfoRow label="Agents working" value={String(health.runningAgents)} />
      <InfoRow
        label="Up"
        value={formatUptime(health.machineUptimeSecs)}
        detail={`Exarch v${health.hiveVersion}, up ${formatUptime(health.hiveUptimeSecs)}`}
      />
    </InfoGroup>
  );
}

function CliRows({ health }: { health: MachineHealth }) {
  return (
    <InfoGroup title="Claude CLI">
      {health.cliVersions.map((cli) => (
        <InfoRow
          key={cli.command}
          label={cli.command}
          value={cli.version ?? "Not found"}
          valueColor={cli.version ? undefined : colors.mutedForeground}
          detail={cli.problem}
        />
      ))}
    </InfoGroup>
  );
}

function Machine({ hive, client }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const health = useMachineHealth(client);
  const action = useHiveAction();
  const canRestart = status === "online" && !action.isBusy;

  async function restart(force: boolean) {
    await client.call<null>(RESTART_HIVE, { force });
  }

  function confirmRestart() {
    const prompt = restartPrompt(hive.name, health.data?.runningAgents ?? 0);
    Alert.alert(prompt.title, prompt.message, [
      { text: "Cancel", style: "cancel" },
      {
        text: prompt.force ? "Stop agents and restart" : "Restart",
        style: "destructive",
        onPress: () => void action.run(() => restart(prompt.force)),
      },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: hive.name }} />
      <Banner status={status} error={health.error ?? action.error} onDismiss={action.clearError} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        refreshControl={
          <RefreshControl
            refreshing={health.isLoading}
            onRefresh={health.reload}
            tintColor={colors.mutedForeground}
            colors={[colors.foreground]}
            progressBackgroundColor={colors.card}
          />
        }
      >
        {health.data ? <HealthRows health={health.data} /> : null}
        <InfoGroup>
          <InfoRow
            label="Usage and cost"
            detail="Tokens, spend and plan limits per account"
            accessibilityHint="Opens this machine's usage"
            onPress={() => router.push({ pathname: "/[hiveId]/usage", params: { hiveId: hive.id } })}
          />
        </InfoGroup>
        {health.data ? <CliRows health={health.data} /> : null}
        <Button
          label="Restart hive"
          tone="danger"
          isDisabled={!canRestart}
          isBusy={action.isBusy}
          accessibilityHint="Asks before restarting"
          onPress={confirmRestart}
        />
        <Text style={styles.hint}>{checkedNote(health.data)}</Text>
        <Text style={styles.hint}>{appVersionLabel()}</Text>
      </ScrollView>
    </>
  );
}

export default function MachineScreen() {
  return <HiveGate render={(connection) => <Machine {...connection} />} />;
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  hint: { ...type.label, color: colors.secondaryLabel },
});
