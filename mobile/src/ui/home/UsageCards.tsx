import { ScrollView, StyleSheet, Text, View } from "react-native";
import { CLAUDE_COMMANDS } from "@desktop/agentOptions";
import type { UsageWindow } from "@desktop/planUsage";
import { formatCost, type AccountSpend, type UsageCosts } from "@desktop/usageCosts";
import type { HiveClient } from "@/hive/client";
import { usePlanUsage, useUsageCosts } from "@/hive/machineHooks";
import { checkedLabel, isOldReading } from "@/hive/usageReadings";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { colors, radii, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";
import { CHROME_FONT_SCALE } from "./layout";

interface UsageCardProps {
  client: HiveClient;
  command: string;
  costs: UsageCosts | null;
  isOnline: boolean;
  now: number;
}

interface LimitProps {
  label: string;
  window: UsageWindow | null;
  isOld: boolean;
}

interface SpendProps {
  account: AccountSpend | undefined;
  isOld: boolean;
}

const CARD_WIDTH = 166;
const CARD_HEIGHT = 128;
const BAR_HEIGHT = 5;
const HOT_PERCENT = 80;
const FULL_PERCENT = 100;

function Limit({ label, window, isOld }: LimitProps) {
  const percent = window ? Math.round(window.utilization) : null;
  const isHot = percent !== null && percent >= HOT_PERCENT && !isOld;
  return (
    <View>
      <View style={styles.line}>
        <Text style={[styles.label, isHot && styles.hot]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {label}
        </Text>
        {percent !== null && (
          <Text style={[styles.value, isHot && styles.hot, isOld && styles.old]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
            {`${percent}%`}
          </Text>
        )}
      </View>
      <View style={styles.track}>
        {percent !== null && (
          <View
            style={[
              styles.fill,
              isHot && styles.hotFill,
              isOld && styles.oldFill,
              { width: `${Math.min(percent, FULL_PERCENT)}%` },
            ]}
          />
        )}
      </View>
    </View>
  );
}

function SpendLine({ label, cost, isOld }: { label: string; cost: number | undefined; isOld: boolean }) {
  return (
    <View style={[styles.line, styles.spendLine]}>
      <Text style={styles.label} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
        {label}
      </Text>
      <Text style={[styles.value, isOld && styles.old]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
        {cost === undefined ? "" : formatCost(cost)}
      </Text>
    </View>
  );
}

function Spend({ account, isOld }: SpendProps) {
  return (
    <>
      <SpendLine label="Today" cost={account?.today.costUsd} isOld={isOld} />
      <SpendLine label="This week" cost={account?.week.costUsd} isOld={isOld} />
    </>
  );
}

function UsageCard({ client, command, costs, isOnline, now }: UsageCardProps) {
  const { data, error } = usePlanUsage(client, command);
  const account = costs?.accounts.find((candidate) => candidate.command === command);
  const usage = data?.usage;
  const isOld = (checkedAt: number | undefined) => !isOnline || isOldReading(checkedAt ?? now, now);
  const isPaidByUse = usage ? !usage.hasPlanLimits : error !== null;
  if (isPaidByUse && costs && !account) return null;
  return (
    <View style={styles.card} accessible>
      <Text style={styles.account} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
        {command}
      </Text>
      {isPaidByUse ? (
        <Spend account={account} isOld={isOld(costs?.generatedAt)} />
      ) : (
        <>
          <Limit label="Session" window={usage?.session ?? null} isOld={isOld(data?.updatedAt)} />
          <Limit label="Week" window={usage?.week ?? null} isOld={isOld(data?.updatedAt)} />
        </>
      )}
    </View>
  );
}

export function UsageCards({ client }: { client: HiveClient }) {
  const isOnline = useSettledStatus(client) === "online";
  const costs = useUsageCosts(client);
  const now = useNow();
  return (
    <>
      <ScrollView
        horizontal
        style={styles.cards}
        contentContainerStyle={styles.content}
        showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_WIDTH + space.sm}
        decelerationRate="fast"
        accessibilityLabel="Usage by account"
      >
        {CLAUDE_COMMANDS.map((command) => (
          <UsageCard
            key={command}
            client={client}
            command={command}
            costs={costs.data}
            isOnline={isOnline}
            now={now}
          />
        ))}
      </ScrollView>
      {!isOnline && costs.data && <Text style={styles.checked}>{checkedLabel(costs.data.generatedAt, now)}</Text>}
    </>
  );
}

const styles = StyleSheet.create({
  cards: { flexGrow: 0 },
  content: { gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs },
  card: {
    width: CARD_WIDTH,
    minHeight: CARD_HEIGHT,
    paddingTop: 14,
    paddingBottom: space.lg,
    paddingHorizontal: space.lg,
    borderRadius: radii.menu,
    backgroundColor: colors.sheetRaised,
  },
  account: { ...type.label, lineHeight: 20, color: colors.bright, fontWeight: "600", marginBottom: 1 },
  line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 9 },
  spendLine: { marginTop: 14 },
  label: { ...type.label, lineHeight: 20, color: colors.soft },
  value: { ...type.body, lineHeight: 20, color: colors.text, fontWeight: "600", fontVariant: ["tabular-nums"] },
  hot: { color: colors.bright },
  old: { color: colors.dim },
  checked: { ...type.label, color: colors.soft, paddingHorizontal: space.lg, paddingTop: space.xs },
  track: {
    height: BAR_HEIGHT,
    marginTop: 5,
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: colors.background,
    overflow: "hidden",
  },
  fill: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: colors.meter },
  hotFill: { backgroundColor: colors.bright },
  oldFill: { backgroundColor: colors.dim },
});
