import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list";
import { useLocalSearchParams } from "expo-router";
import type { Step } from "@desktop/types";
import { agentElapsedMs } from "@/hive/chatAgents";
import type { HiveConnection } from "@/hive/connections";
import { chatSizes } from "@/ui/chat/chatTheme";
import { CopyReply } from "@/ui/chat/CopyReply";
import { stateLabel, type CrewMate } from "@/ui/chat/crew";
import { useFoot } from "@/ui/chat/dockMotion";
import { LeafView } from "@/ui/chat/LeafView";
import type { Leaf } from "@/ui/chat/markdown/leaves";
import { markdownLeaves } from "@/ui/chat/markdown/liveMarkdown";
import { StepLine } from "@/ui/chat/ThreadRowView";
import { useCrew } from "@/ui/chat/useCrew";
import { elapsedWords } from "@/ui/chat/words";
import { QuietMark } from "@/ui/ExarchMark";
import { HiveGate } from "@/ui/HiveGate";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, sizes, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

type AgentRow =
  | { readonly key: string; readonly kind: "step"; readonly step: Step; readonly isNow: boolean }
  | { readonly key: string; readonly kind: "leaf"; readonly leaf: Leaf; readonly isFirst: boolean }
  | { readonly key: string; readonly kind: "copy"; readonly text: string };

const SECOND_MS = 1000;
const ASK_SIZE = 20;

function rowsOf({ agent, state }: CrewMate): AgentRow[] {
  const steps = agent.steps.map((step, index): AgentRow => ({
    key: step.id,
    kind: "step",
    step,
    isNow: state === "running" && index === agent.steps.length - 1,
  }));
  const leaves = agent.summary ? markdownLeaves(agent.summary) : [];
  return [
    ...steps,
    ...leaves.map((leaf, index): AgentRow => ({
      key: `summary:${index}`,
      kind: "leaf",
      leaf,
      isFirst: index === 0 && steps.length > 0,
    })),
    ...(agent.summary && leaves.length > 0 ? [{ key: "copy", kind: "copy", text: agent.summary } as const] : []),
  ];
}

function renderRow({ item }: ListRenderItemInfo<AgentRow>) {
  if (item.kind === "step") {
    return (
      <View style={styles.row}>
        <StepLine step={item.step} isNow={item.isNow} />
      </View>
    );
  }
  if (item.kind === "copy") {
    return (
      <View style={[styles.row, styles.copy]}>
        <CopyReply text={item.text} happenedAt={null} />
      </View>
    );
  }
  return (
    <View style={[styles.row, { paddingTop: item.leaf.gap }, item.isFirst && styles.summaryStart]}>
      {item.isFirst && <View style={styles.divider} />}
      <LeafView key={item.key} id={item.key} leaf={item.leaf} gap={item.leaf.gap} />
    </View>
  );
}

function AgentHeader({ mate }: { mate: CrewMate }) {
  const now = useNow(SECOND_MS);
  const elapsed = agentElapsedMs(mate.agent, now);
  const subtitle = [stateLabel(mate.state), elapsed !== null && elapsedWords(elapsed)].filter(Boolean).join(" · ");
  return <ScreenHeader title={mate.agent.title} subtitle={subtitle} />;
}

function AgentBody({ mate }: { mate: CrewMate }) {
  const foot = useFoot();
  const rows = useMemo(() => rowsOf(mate), [mate]);
  const isAsking = mate.state === "approval";
  return (
    <FlashList
      data={rows}
      renderItem={renderRow}
      keyExtractor={(row) => row.key}
      getItemType={(row) => (row.kind === "leaf" ? row.leaf.content.kind : row.kind)}
      contentContainerStyle={{ paddingBottom: foot + space.xl }}
      ListHeaderComponent={<Text style={styles.agentType}>{mate.agent.agentType}</Text>}
      ListFooterComponent={
        isAsking ? (
          <View style={styles.asking}>
            <StatusGlyph status="permission" size={ASK_SIZE} />
            <Text style={styles.askingText}>Waiting for your OK in the chat</Text>
          </View>
        ) : null
      }
    />
  );
}

function Agent({ client }: HiveConnection) {
  const { chatId, agentId } = useLocalSearchParams<{ chatId: string; agentId: string }>();
  const { everyone, isLoading } = useCrew(client, chatId);
  const mate = everyone.find(({ agent }) => agent.id === agentId);
  return (
    <View style={styles.screen}>
      {mate ? <AgentHeader mate={mate} /> : <ScreenHeader title="Agent" />}
      {mate ? (
        <AgentBody mate={mate} />
      ) : (
        <View style={styles.empty}>
          {isLoading ? <QuietMark /> : <Text style={styles.askingText}>This agent is no longer listed.</Text>}
        </View>
      )}
    </View>
  );
}

export default function AgentScreen() {
  return <HiveGate render={(connection) => <Agent {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  row: { paddingHorizontal: chatSizes.threadInset },
  agentType: {
    ...type.label,
    color: colors.soft,
    paddingTop: 18,
    paddingBottom: space.sm,
    paddingHorizontal: chatSizes.threadInset,
  },
  summaryStart: { paddingTop: 22 },
  divider: { height: 1, marginBottom: 22, backgroundColor: colors.border },
  copy: { paddingTop: 10 },
  asking: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.gutter,
    minHeight: sizes.statusRow,
    paddingHorizontal: chatSizes.threadInset,
  },
  askingText: { ...type.body, color: colors.soft },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 140 },
});
