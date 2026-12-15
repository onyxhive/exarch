import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { HiveConnection } from "@/hive/connections";
import { CrewList } from "@/ui/chat/CrewList";
import { useFoot } from "@/ui/chat/dockMotion";
import { useCrew } from "@/ui/chat/useCrew";
import { QuietMark } from "@/ui/ExarchMark";
import { HiveGate } from "@/ui/HiveGate";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { colors, space, type } from "@/ui/theme";

function Crew({ hive, client }: HiveConnection) {
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const { latest, isLoading } = useCrew(client, chatId);
  const foot = useFoot();
  const openAgent = (agentId: string) =>
    router.push({ pathname: "/[hiveId]/agents/[chatId]/[agentId]", params: { hiveId: hive.id, chatId, agentId } });
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Agents" />
      {latest.length > 0 ? (
        <ScrollView contentContainerStyle={[styles.list, { paddingBottom: foot + space.xl }]}>
          <CrewList crew={latest} pressedColor={colors.raised} onOpen={openAgent} />
        </ScrollView>
      ) : (
        <View style={styles.empty}>
          {isLoading ? <QuietMark /> : <Text style={styles.emptyText}>No agents in the last turn.</Text>}
        </View>
      )}
    </View>
  );
}

export default function CrewScreen() {
  return <HiveGate render={(connection) => <Crew {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { paddingTop: 14, paddingHorizontal: space.sm },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 140 },
  emptyText: { ...type.rowTitle, color: colors.soft },
});
