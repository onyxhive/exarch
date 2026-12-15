import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { Stack, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatCost, type AccountSpend, type SpendWindow } from "@desktop/usageCosts";
import type { HiveClient } from "@/hive/client";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { usePlanUsage, useUsageCosts } from "@/hive/machineHooks";
import { costliestFirst, costNote, machineTotal } from "@/hive/usageCosts";
import { checkedLabel, isOldReading } from "@/hive/usageReadings";
import { Banner } from "@/ui/Banner";
import { HiveGate } from "@/ui/HiveGate";
import { InfoGroup, InfoRow } from "@/ui/InfoRows";
import { PlanLimits, SpendRow, WindowPicker } from "@/ui/SpendViews";
import { colors, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

interface AccountSectionProps {
  client: HiveClient;
  account: AccountSpend;
  window: SpendWindow;
  now: number;
}

function AccountSection({ client, account, window, now }: AccountSectionProps) {
  const limits = usePlanUsage(client, account.command);
  return (
    <InfoGroup title={account.command}>
      <SpendRow label="Spent" spend={account[window]} />
      <Text style={styles.limitsTitle}>Plan limits</Text>
      <PlanLimits reading={limits} now={now} />
    </InfoGroup>
  );
}

function Usage({ hive, client }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const costs = useUsageCosts(client);
  const [window, setWindow] = useState<SpendWindow>("today");
  const now = useNow();
  const data = costs.data;
  const chats = data ? costliestFirst(data.topChats, window) : [];
  const isOld = data !== null && (status !== "online" || isOldReading(data.generatedAt, now));
  const ageNote = isOld ? checkedLabel(data.generatedAt, now) : null;

  return (
    <>
      <Stack.Screen options={{ title: `${hive.name} usage` }} />
      <Banner status={status} error={costs.error} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
        refreshControl={
          <RefreshControl
            refreshing={costs.isLoading && data !== null}
            onRefresh={costs.reload}
            tintColor={colors.mutedForeground}
            colors={[colors.foreground]}
            progressBackgroundColor={colors.card}
          />
        }
      >
        <WindowPicker value={window} onChange={setWindow} />
        {!data ? (
          !costs.error && <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading usage" />
        ) : (
          <>
            <InfoGroup>
              <SpendRow label="All accounts" spend={machineTotal(data)[window]} />
            </InfoGroup>
            {data.accounts.map((account) => (
              <AccountSection key={account.command} client={client} account={account} window={window} now={now} />
            ))}
            <InfoGroup title="Costliest chats">
              {chats.length === 0 ? (
                <InfoRow label="No spend in this window" />
              ) : (
                chats.map((chat) => (
                  <InfoRow
                    key={chat.chatId}
                    label={chat.title}
                    detail={chat.command}
                    value={formatCost(chat[window].costUsd)}
                    onPress={() =>
                      router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: chat.chatId } })
                    }
                  />
                ))
              )}
            </InfoGroup>
            <Text style={styles.hint}>{[ageNote, costNote(data.unpricedModels)].filter(Boolean).join(" ")}</Text>
          </>
        )}
      </ScrollView>
    </>
  );
}

export default function UsageScreen() {
  return <HiveGate render={(connection) => <Usage {...connection} />} />;
}

const styles = StyleSheet.create({
  content: { gap: space.lg, padding: space.lg },
  limitsTitle: {
    ...type.label,
    color: colors.secondaryLabel,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  hint: { ...type.label, color: colors.secondaryLabel },
});
