import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatCost, type SpendWindow } from "@desktop/usageCosts";
import { useAllMachineCosts } from "@/hive/machineHooks";
import { combinedCosts, costliestFirst, costNote, type MachineCosts } from "@/hive/usageCosts";
import { checkedLabel, isOldReading } from "@/hive/usageReadings";
import { InfoGroup, InfoRow } from "@/ui/InfoRows";
import { SpendRow, WindowPicker } from "@/ui/SpendViews";
import { colors, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

function missingNote(missing: string[]): string | null {
  if (missing.length === 0) return null;
  return `Not counted because they are not connected: ${missing.join(", ")}.`;
}

function ageNote(machines: readonly MachineCosts[], now: number): string | null {
  const oldest = Math.min(...machines.map(({ costs }) => costs.generatedAt));
  return machines.length > 0 && isOldReading(oldest, now) ? checkedLabel(oldest, now) : null;
}

export default function AllMachinesUsageScreen() {
  const insets = useSafeAreaInsets();
  const reading = useAllMachineCosts();
  const [window, setWindow] = useState<SpendWindow>("today");
  const now = useNow();
  const combined = combinedCosts(reading.machines);
  const chats = costliestFirst(combined.topChats, window);
  const hiveIdOf = (machine: string) => reading.machines.find((candidate) => candidate.machine === machine)?.hiveId;
  const isEmpty = reading.machines.length === 0;

  function openHiveUsage(machine: string) {
    const hiveId = hiveIdOf(machine);
    if (hiveId) router.push({ pathname: "/[hiveId]/usage", params: { hiveId } });
  }

  function openChat(machine: string, chatId: string) {
    const hiveId = hiveIdOf(machine);
    if (hiveId) router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId, chatId } });
  }

  return (
    <>
      <Stack.Screen options={{ title: "Usage" }} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        refreshControl={
          <RefreshControl
            refreshing={reading.isLoading && !isEmpty}
            onRefresh={reading.reload}
            tintColor={colors.mutedForeground}
            colors={[colors.foreground]}
            progressBackgroundColor={colors.card}
          />
        }
      >
        <WindowPicker value={window} onChange={setWindow} />
        {isEmpty && reading.isLoading ? (
          <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading usage" />
        ) : isEmpty ? (
          <Text style={styles.empty}>No hive is connected right now.</Text>
        ) : (
          <>
            <InfoGroup>
              <SpendRow label="All machines" spend={combined.total[window]} />
            </InfoGroup>
            <InfoGroup title="Accounts">
              {combined.accounts.map((account) => (
                <SpendRow key={account.command} label={account.command} spend={account[window]} />
              ))}
            </InfoGroup>
            <InfoGroup title="Machines">
              {combined.machines.map(({ machine, spend }) => (
                <SpendRow key={machine} label={machine} spend={spend[window]} onPress={() => openHiveUsage(machine)} />
              ))}
            </InfoGroup>
            <InfoGroup title="Costliest chats">
              {chats.length === 0 ? (
                <InfoRow label="No spend in this window" />
              ) : (
                chats.map((chat) => (
                  <InfoRow
                    key={`${chat.machine}/${chat.chatId}`}
                    label={chat.title}
                    detail={`${chat.machine} · ${chat.command}`}
                    value={formatCost(chat[window].costUsd)}
                    onPress={() => openChat(chat.machine, chat.chatId)}
                  />
                ))
              )}
            </InfoGroup>
          </>
        )}
        <Text style={styles.hint}>
          {[ageNote(reading.machines, now), costNote(combined.unpricedModels), missingNote(reading.missing)].filter(Boolean).join(" ")}
        </Text>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  empty: { ...type.body, color: colors.mutedForeground },
  hint: { ...type.label, color: colors.secondaryLabel },
});
