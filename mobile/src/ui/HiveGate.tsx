import type { ReactNode } from "react";
import { StyleSheet, Text } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useHive, type HiveConnection } from "@/hive/connections";
import { HiveClientContext } from "./HiveClientContext";
import { colors, space, type } from "./theme";

export function HiveGate({ render }: { render: (connection: HiveConnection) => ReactNode }) {
  const { hiveId } = useLocalSearchParams<{ hiveId: string }>();
  const connection = useHive(hiveId);
  if (!connection) return <Text style={styles.missing}>This hive was removed.</Text>;
  return (
    <HiveClientContext key={connection.connectionId} value={connection.client}>
      {render(connection)}
    </HiveClientContext>
  );
}

const styles = StyleSheet.create({
  missing: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
