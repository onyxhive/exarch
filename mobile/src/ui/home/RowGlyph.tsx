import { use } from "react";
import { StyleSheet, View } from "react-native";
import type { TaskStatus } from "@desktop/types";
import { ExarchMark } from "@/ui/ExarchMark";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors } from "@/ui/theme";
import { AwakeContext } from "./AwakeContext";
import { GLYPH_COLUMN } from "./layout";

const GLYPH_SIZE = 24;
const MARK_WIDTH = 25;

export function RowGlyph({ status }: { status: TaskStatus }) {
  const isAwake = use(AwakeContext);
  return (
    <View style={styles.column}>
      {status === "running" && !isAwake ? (
        <ExarchMark width={MARK_WIDTH} color={colors.mark} />
      ) : (
        <StatusGlyph status={status} size={status === "running" ? MARK_WIDTH : GLYPH_SIZE} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: GLYPH_COLUMN, alignItems: "center" },
});
