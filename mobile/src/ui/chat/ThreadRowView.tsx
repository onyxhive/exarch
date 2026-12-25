import { memo, useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { Step } from "@desktop/types";
import type { FileEdits } from "@/hive/editDiff";
import { Icon } from "../Icon";
import { timings } from "../motion";
import { PressableScale } from "../PressableScale";
import { StatusGlyph } from "../StatusGlyph";
import { colors, fonts, radii, sizes, space, type } from "../theme";
import { chatSizes, exactMono, tones } from "./chatTheme";
import { CopyReply } from "./CopyReply";
import { LeafView } from "./LeafView";
import { SelectableText } from "./SelectableText";
import { editedFilesOf, type ThreadRow } from "./threadRows";
import { UserBubble } from "./UserBubble";
import { foldLabel, presentStep, stepWords } from "./words";

export interface RowActions {
  readonly toggleFold: (itemId: string) => void;
  readonly openFile: (path: string) => void;
  readonly openCrew: () => void;
  readonly retry: (outgoingId: string) => void;
  readonly discard: (outgoingId: string) => void;
  readonly resend: (text: string, images: readonly unknown[]) => void;
}

type RowOf<K extends ThreadRow["kind"]> = Extract<ThreadRow, { kind: K }>;

interface RowProps {
  row: ThreadRow;
  isHighlighted: boolean;
  actions: RowActions;
}

const STEP_ICON_SIZE = 19;
const NOTE_ICON_SIZE = 20;
const CREW_ICON_SIZE = 18;
const CHEVRON_SIZE = 20;
const PROBLEM_GLYPH_SIZE = 22;
const ICON_STROKE = 2;
const QUARTER_TURN = 90;
const ROW_PRESSED_SCALE = 1;
const STATEFUL_LEAVES: readonly string[] = ["code", "table", "image", "media"];

export function ChangeCount({ added, removed }: { added: number; removed: number }) {
  return (
    <Text style={styles.changes} accessibilityLabel={`${added} lines added, ${removed} removed`}>
      <Text style={styles.added}>{`+${added}`}</Text>
      <Text style={styles.removed}>{` −${removed}`}</Text>
    </Text>
  );
}

function totalOf(files: readonly FileEdits[]): { added: number; removed: number } {
  return files.reduce(
    (total, file) => ({ added: total.added + file.added, removed: total.removed + file.removed }),
    { added: 0, removed: 0 },
  );
}

function FoldRow({ row, onToggle }: { row: RowOf<"fold">; onToggle: () => void }) {
  const { steps, files, isOpen } = row;
  const failedCount = steps.filter((step) => step.isFailed).length;
  const label = foldLabel(steps.length, files, failedCount);
  const changes = files > 0 ? totalOf(editedFilesOf(steps)) : null;
  const turn = useSharedValue(isOpen ? QUARTER_TURN : 0);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));

  useEffect(() => {
    turn.set(withTiming(isOpen ? QUARTER_TURN : 0, timings.slideOff));
  }, [isOpen, turn]);

  return (
    <PressableScale
      style={styles.fold}
      pressedScale={ROW_PRESSED_SCALE}
      onPress={onToggle}
      accessibilityLabel={label}
      accessibilityState={{ expanded: isOpen }}
    >
      <Animated.View style={chevron}>
        <Icon name="chevronRight" size={CHEVRON_SIZE} strokeWidth={ICON_STROKE} color={colors.soft} />
      </Animated.View>
      <Text style={styles.foldLabel} numberOfLines={1}>
        {label}
      </Text>
      {changes && changes.added + changes.removed > 0 && <ChangeCount {...changes} />}
    </PressableScale>
  );
}

export function StepLine({ step, isNow = false }: { step: Step; isNow?: boolean }) {
  const { icon, past } = stepWords(step.verb);
  const isBad = step.isFailed || step.decision === "deny";
  const color = isNow ? colors.bright : isBad ? colors.bad : colors.soft;
  const words = isNow ? presentStep({ verb: step.verb, detail: "" }) : past;
  return (
    <View style={styles.step}>
      <View style={styles.stepIcon}>
        <Icon name={icon} size={STEP_ICON_SIZE} color={color} />
      </View>
      <SelectableText style={[styles.stepText, { color }]}>
        {`${words} `}
        <Text style={styles.stepDetail}>{step.detail}</Text>
        {step.isFailed ? " failed" : null}
      </SelectableText>
    </View>
  );
}

function FileRow({ row, onPress }: { row: RowOf<"file">; onPress: () => void }) {
  const { file, isFirst, isLast } = row;
  return (
    <PressableScale
      style={[styles.file, isFirst && styles.firstFile, isLast && styles.lastFile]}
      color={colors.raised}
      pressedColor={colors.raisedPressed}
      pressedScale={ROW_PRESSED_SCALE}
      onPress={onPress}
      accessibilityLabel={`Changes to ${file.name}, ${file.added} lines added, ${file.removed} removed`}
    >
      <Icon name="file" size={NOTE_ICON_SIZE} color={colors.soft} />
      <Text style={styles.fileName} numberOfLines={1} ellipsizeMode="head">
        {file.folder ? `${file.folder}/${file.name}` : file.name}
      </Text>
      <ChangeCount added={file.added} removed={file.removed} />
    </PressableScale>
  );
}

function NoteRow({ row }: { row: RowOf<"note"> }) {
  return (
    <View style={styles.note} accessible>
      <Icon name={row.icon} size={NOTE_ICON_SIZE} strokeWidth={ICON_STROKE} color={colors.soft} />
      <Text style={styles.noteText}>{row.text}</Text>
      {row.detail && (
        <Text style={styles.noteDetail} numberOfLines={1}>
          {row.detail}
        </Text>
      )}
    </View>
  );
}

function ProblemRow({ text }: { text: string }) {
  return (
    <View style={styles.problem}>
      <StatusGlyph status="failed" size={PROBLEM_GLYPH_SIZE} />
      <SelectableText style={styles.problemText}>
        {text}
      </SelectableText>
    </View>
  );
}

function CrewRow({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <PressableScale style={styles.note} pressedScale={ROW_PRESSED_SCALE} onPress={onPress}>
      <Text style={styles.noteText}>{text}</Text>
      <Icon name="chevronRight" size={CREW_ICON_SIZE} strokeWidth={ICON_STROKE} color={colors.soft} />
    </PressableScale>
  );
}

function RowBody({ row, actions }: Omit<RowProps, "isHighlighted">) {
  switch (row.kind) {
    case "user":
      return (
        <UserBubble
          text={row.text}
          images={row.images}
          happenedAt={row.happenedAt}
          sendState={row.sendState}
          onRetry={() => actions.retry(row.key)}
          onDiscard={() => actions.discard(row.key)}
          onResend={() => actions.resend(row.text, row.images)}
        />
      );
    case "leaf": {
      const isStateful = STATEFUL_LEAVES.includes(row.leaf.content.kind);
      return <LeafView key={isStateful ? row.key : undefined} id={row.key} leaf={row.leaf} gap={row.gap} />;
    }
    case "fold":
      return <FoldRow key={row.itemId} row={row} onToggle={() => actions.toggleFold(row.itemId)} />;
    case "step":
      return <StepLine step={row.step} />;
    case "file":
      return <FileRow row={row} onPress={() => actions.openFile(row.file.path)} />;
    case "note":
      return <NoteRow row={row} />;
    case "problem":
      return <ProblemRow text={row.text} />;
    case "crew":
      return <CrewRow text={row.text} onPress={actions.openCrew} />;
    case "copy":
      return <CopyReply key={row.key} text={row.text} happenedAt={row.happenedAt} />;
  }
}

export const ThreadRowView = memo(function ThreadRowView({ row, isHighlighted, actions }: RowProps) {
  return (
    <View style={[styles.row, { paddingTop: row.gap }]}>
      {isHighlighted && <View style={[styles.highlight, { top: row.gap - space.sm }]} />}
      <RowBody row={row} actions={actions} />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { paddingHorizontal: chatSizes.threadInset },
  highlight: {
    position: "absolute",
    left: space.sm,
    right: space.sm,
    bottom: -space.sm,
    borderRadius: radii.control,
    backgroundColor: colors.pressed,
  },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: sizes.statusRow,
    borderRadius: 14,
  },
  foldLabel: { flex: 1, ...type.body, color: colors.soft },
  changes: { ...type.caption, fontFamily: fonts.mono },
  added: { color: colors.good },
  removed: { color: colors.bad },
  step: { flexDirection: "row", gap: space.md, paddingVertical: 6 },
  stepIcon: { width: 20, paddingTop: 1 },
  stepText: { flex: 1, ...type.body },
  stepDetail: { ...exactMono, fontSize: 13 },
  file: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 50, paddingHorizontal: 14 },
  firstFile: { borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card },
  lastFile: { borderBottomLeftRadius: radii.card, borderBottomRightRadius: radii.card },
  fileName: { flex: 1, ...type.caption, ...exactMono, color: colors.bright },
  note: { flexDirection: "row", alignItems: "center", gap: space.gutter, minHeight: sizes.statusRow },
  noteText: { ...type.body, color: colors.soft },
  noteDetail: { flex: 1, ...type.caption, ...exactMono, color: colors.soft },
  problem: {
    flexDirection: "row",
    gap: space.gutter,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
    borderRadius: radii.card,
    backgroundColor: colors.deletionBackground,
  },
  problemText: { flex: 1, ...type.body, lineHeight: 22, color: tones.problemText },
});
