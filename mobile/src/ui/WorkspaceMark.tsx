import { memo, useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { Workspace } from "@desktop/types";
import { colors } from "./theme";

const MARK_SIZE = {
  small: 20,
  medium: 32,
  large: 64,
};
const CORNER_RATIO = 0.25;
const LETTER_RATIO = 0.5;

interface WorkspaceMarkProps {
  workspace: Pick<Workspace, "name" | "logo">;
  size?: keyof typeof MARK_SIZE;
}

export const WorkspaceMark = memo(function WorkspaceMark({ workspace, size = "small" }: WorkspaceMarkProps) {
  const side = MARK_SIZE[size];
  const frame = { width: side, height: side, borderRadius: side * CORNER_RATIO };
  const logo = workspace.logo;
  const source = useMemo(() => (logo ? { uri: imageSourceOf(logo) } : null), [logo]);
  if (source) {
    return <Image source={source} style={frame} aria-hidden />;
  }
  return (
    <View style={[styles.tile, frame]} aria-hidden>
      <Text style={[styles.letter, { fontSize: side * LETTER_RATIO, lineHeight: side }]}>
        {workspace.name.charAt(0)}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center", backgroundColor: colors.foreground },
  letter: { color: colors.window, fontWeight: "600", textTransform: "uppercase", includeFontPadding: false },
});
