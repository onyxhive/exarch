import { useRef, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { ChatOptions } from "@desktop/api";
import { needsRespawn } from "@desktop/liveOptions";
import { Icon } from "../Icon";
import { useMenu } from "../Menu";
import { PressableScale } from "../PressableScale";
import { Sheet } from "../Sheet";
import { colors, radii, space, type } from "../theme";
import { setupRows, type SetupLists, type SetupRow } from "./agentSetup";

interface SetupSheetProps {
  options: ChatOptions;
  lists: SetupLists;
  isBusy: boolean;
  isOpen: boolean;
  onChange: (change: Partial<ChatOptions>) => void;
  onClose: () => void;
}

const ROW_HEIGHT = 56;
const CHEVRON_SIZE = 20;
const ROW_PRESSED_SCALE = 1;

function Row({ row, isFirst, onChange }: { row: SetupRow; isFirst: boolean; onChange: SetupSheetProps["onChange"] }) {
  const { label, value, isLocked, choices } = row;
  const { anchor, open } = useMenu(
    choices.map((choice) => ({
      label: choice.label,
      isPicked: choice.isPicked,
      onPress: () => onChange(choice.change),
    })),
  );
  return (
    <PressableScale
      ref={anchor}
      style={[styles.row, !isFirst && styles.divided]}
      pressedColor={colors.control}
      pressedScale={ROW_PRESSED_SCALE}
      disabled={isLocked}
      onPress={open}
      accessibilityLabel={`${label}, ${value}`}
      accessibilityHint="Opens a list of choices"
      accessibilityState={{ disabled: isLocked }}
    >
      <Text style={[styles.label, isLocked && styles.locked]}>{label}</Text>
      <Text style={[styles.value, isLocked && styles.lockedValue]} numberOfLines={1}>
        {value}
      </Text>
      <Icon name="chevronDown" size={CHEVRON_SIZE} color={isLocked ? colors.dim : colors.soft} />
    </PressableScale>
  );
}

export function SetupSheet({ options, lists, isBusy, isOpen, onChange, onClose }: SetupSheetProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const needsRestart = (change: Partial<ChatOptions>) => needsRespawn(options, change);
  const rows = setupRows(options, lists, isBusy ? needsRestart : undefined);
  return (
    <Sheet title="Agent" isKeptReady isOpen={isOpen} onClose={onClose} scrollableRef={scroller}>
      <ScrollView ref={scroller} contentContainerStyle={styles.content}>
        {isBusy && <Text style={styles.note}>Stop the turn to change the rest.</Text>}
        <View style={styles.rows}>
          {rows.map((row, index) => (
            <Row key={row.label} row={row} isFirst={index === 0} onChange={onChange} />
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: space.sm, paddingHorizontal: space.md },
  note: { ...type.body, color: colors.text, paddingHorizontal: space.gutter, paddingBottom: 14 },
  rows: { overflow: "hidden", borderRadius: radii.bubble, backgroundColor: colors.sheetRaised },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: ROW_HEIGHT,
    paddingLeft: 18,
    paddingRight: space.md,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  label: { ...type.rowTitle, color: colors.text },
  value: { flex: 1, ...type.rowTitle, color: colors.bright, fontWeight: "600", textAlign: "right" },
  locked: { color: colors.dim },
  lockedValue: { color: colors.dim, fontWeight: "400" },
});
