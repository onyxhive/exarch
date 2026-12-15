import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Workspace } from "@desktop/types";
import type { ChatCounts } from "@/hive/board";
import { blockedCount, needsYouCount } from "@/hive/useScopeCounts";
import { longPressHaptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, radii, space, type } from "@/ui/theme";
import { WorkspaceMark } from "@/ui/WorkspaceMark";

interface WorkspaceRowProps {
  workspace: Workspace;
  counts: ChatCounts | undefined;
  isCurrent: boolean;
  isOnline: boolean;
  hasOldCounts: boolean;
  onPress: () => void;
  onManage: () => void;
}

const SIGNAL_SIZE = 18;
const PLUS_SIZE = 19;
const ROW_PRESSED_SCALE = 0.985;
const MANAGE_ACTION = "manage";

function signalOf(counts: ChatCounts | undefined): { label: string; content: ReactNode } | null {
  if (!counts) return null;
  const waiting = needsYouCount(counts);
  if (waiting > 0) {
    return {
      label: `${waiting} need you`,
      content: (
        <>
          <Text style={styles.count}>{waiting}</Text>
          <StatusGlyph status={blockedCount(counts) > 0 ? "permission" : "review"} size={SIGNAL_SIZE} />
        </>
      ),
    };
  }
  if (counts.running > 0) return { label: "Running", content: <StatusGlyph status="running" size={SIGNAL_SIZE + 2} /> };
  return null;
}

export function WorkspaceRow({
  workspace,
  counts,
  isCurrent,
  isOnline,
  hasOldCounts,
  onPress,
  onManage,
}: WorkspaceRowProps) {
  const signal = isOnline ? signalOf(counts) : null;

  function manage() {
    longPressHaptic();
    onManage();
  }

  return (
    <PressableScale
      style={styles.row}
      color={isCurrent ? colors.float : colors.sheet}
      pressedColor={isCurrent ? colors.floatPressed : colors.sheetRaised}
      pressedScale={ROW_PRESSED_SCALE}
      onPress={onPress}
      onLongPress={manage}
      accessibilityLabel={[workspace.name, signal?.label].filter(Boolean).join(", ")}
      accessibilityState={{ selected: isCurrent }}
      accessibilityActions={[{ name: MANAGE_ACTION, label: "Open workspace settings" }]}
      onAccessibilityAction={(event) => event.nativeEvent.actionName === MANAGE_ACTION && onManage()}
    >
      <View style={!isOnline && styles.awayMark}>
        <WorkspaceMark workspace={workspace} size="medium" />
      </View>
      <Text
        style={[styles.name, isCurrent && styles.currentName, !isOnline && styles.awayName]}
        numberOfLines={1}
      >
        {workspace.name}
      </Text>
      {signal && <View style={[styles.signal, hasOldCounts && styles.oldSignal]}>{signal.content}</View>}
    </PressableScale>
  );
}

export function NewWorkspaceRow({ onPress }: { onPress: () => void }) {
  return (
    <PressableScale
      style={styles.row}
      color={colors.sheet}
      pressedColor={colors.sheetRaised}
      pressedScale={ROW_PRESSED_SCALE}
      onPress={onPress}
    >
      <View style={styles.newMark}>
        <Icon name="plus" size={PLUS_SIZE} strokeWidth={2} color={colors.text} />
      </View>
      <Text style={[styles.name, styles.newName]}>New workspace</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 50,
    paddingVertical: space.xs,
    paddingLeft: space.sm,
    paddingRight: 14,
    borderRadius: 19,
  },
  name: { flex: 1, ...type.action, color: colors.bright, fontWeight: "500" },
  currentName: { fontWeight: "600" },
  newName: { color: colors.text },
  awayName: { color: colors.dim },
  awayMark: { opacity: 0.5 },
  newMark: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.outline,
  },
  signal: { flexDirection: "row", alignItems: "center", gap: space.sm, borderRadius: radii.pill },
  oldSignal: { opacity: 0.5 },
  count: { ...type.label, color: colors.bright, fontWeight: "500", fontVariant: ["tabular-nums"] },
});
