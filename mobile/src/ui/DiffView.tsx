import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { DiffLineKind } from "@desktop/diffText";
import { firstLinesOf, type EditHunk, type FileEdits } from "@/hive/editDiff";
import { Icon } from "./Icon";
import { colors, fonts, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "./theme";

const MAX_SHOWN_LINES = 400;
const HUNK_GAP = "⋯";
const SIGN: Record<DiffLineKind, string> = { context: " ", addition: "+", deletion: "-" };
const ROW_HIT_SLOP = { top: 4, bottom: 4 };

export function DiffStat({ added, removed }: { added: number; removed: number }) {
  return (
    <Text style={styles.stat} accessibilityLabel={`${added} lines added, ${removed} removed`}>
      <Text style={styles.added}>{`+${added}`}</Text>
      <Text style={styles.removed}>{`  −${removed}`}</Text>
    </Text>
  );
}

function DiffLineRow({ kind, text }: { kind: DiffLineKind; text: string }) {
  return (
    <Text
      style={[styles.line, kind === "addition" && styles.addition, kind === "deletion" && styles.deletion]}
      selectable
    >
      <Text style={styles.sign}>{SIGN[kind]}</Text>
      {` ${text}`}
    </Text>
  );
}

export function DiffHunks({ hunks, isClipped = false }: { hunks: readonly EditHunk[]; isClipped?: boolean }) {
  const shown = firstLinesOf(hunks, MAX_SHOWN_LINES);
  const notes = [
    shown.hiddenCount > 0 ? `${shown.hiddenCount} more lines not shown` : null,
    isClipped ? "Very long change, cut short" : null,
  ].filter((note) => note !== null);
  return (
    <View style={styles.diff}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          {shown.hunks.map((hunk, at) => (
            <View key={at}>
              {at > 0 ? <Text style={styles.gap}>{HUNK_GAP}</Text> : null}
              {hunk.map((line, index) => (
                <DiffLineRow key={index} kind={line.kind} text={line.text} />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      {notes.map((note) => (
        <Text key={note} style={styles.note}>
          {note}
        </Text>
      ))}
    </View>
  );
}

export function FileEditRow({ file, startsOpen = false }: { file: FileEdits; startsOpen?: boolean }) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        hitSlop={ROW_HIT_SLOP}
        onPress={() => setIsOpen(!isOpen)}
        accessibilityRole="button"
        accessibilityLabel={`Changes to ${file.name}`}
        accessibilityState={{ expanded: isOpen }}
      >
        <Icon name="pencil" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
        <Text style={styles.name} numberOfLines={1}>
          {file.name}
          {file.folder ? <Text style={styles.folder}>{`  ${file.folder}`}</Text> : null}
        </Text>
        <DiffStat added={file.added} removed={file.removed} />
        <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
      </Pressable>
      {isOpen && <DiffHunks hunks={file.hunks} isClipped={file.isClipped} />}
    </View>
  );
}

const styles = StyleSheet.create({
  stat: { ...type.caption, fontFamily: fonts.mono },
  added: { color: colors.success },
  removed: { color: colors.failed },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET - space.md,
    paddingHorizontal: space.sm,
    marginHorizontal: -space.sm,
    borderRadius: radii.control,
  },
  pressed: { backgroundColor: colors.pressed },
  name: { flex: 1, ...type.label, color: colors.foreground },
  folder: { color: colors.secondaryLabel },
  diff: {
    marginTop: space.xs,
    paddingVertical: space.sm,
    borderRadius: radii.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.codeBackground,
  },
  line: { ...type.caption, fontFamily: fonts.mono, color: colors.foreground, paddingHorizontal: space.sm },
  addition: { backgroundColor: colors.additionBackground },
  deletion: { backgroundColor: colors.deletionBackground },
  sign: { color: colors.secondaryLabel },
  gap: { ...type.caption, fontFamily: fonts.mono, color: colors.secondaryLabel, paddingHorizontal: space.sm },
  note: { ...type.caption, color: colors.secondaryLabel, paddingHorizontal: space.sm, paddingTop: space.xs },
});
