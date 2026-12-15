import { StyleSheet, View } from "react-native";
import type { TaskStatus } from "@desktop/types";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { GLYPH_COLUMN } from "./layout";

const GLYPH_SIZE = 24;
const MARK_WIDTH = 25;

export function RowGlyph({ status }: { status: TaskStatus }) {
  return (
    <View style={styles.column}>
      <StatusGlyph status={status} size={status === "running" ? MARK_WIDTH : GLYPH_SIZE} />
    </View>
  );
}

const styles = StyleSheet.create({
  column: { width: GLYPH_COLUMN, alignItems: "center" },
});
