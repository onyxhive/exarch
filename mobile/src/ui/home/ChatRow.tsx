import { memo } from "react";
import { StyleSheet, Text, View, type AccessibilityActionEvent } from "react-native";
import { displayTitle } from "@desktop/tasks";
import type { Chat, TaskStatus } from "@desktop/types";
import { rowTime, spokenTime } from "@/hive/rowTime";
import { longPressHaptic } from "@/ui/haptics";
import type { IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { SwipeRow } from "@/ui/SwipeRow";
import { colors, space, type } from "@/ui/theme";
import { GLYPH_COLUMN } from "./layout";
import { RowGlyph } from "./RowGlyph";

export interface DoneChange {
  readonly label: string;
  readonly swipeLabel: string;
  readonly icon: IconName;
  readonly isDone: boolean;
}

interface ChatRowProps {
  chat: Chat;
  project: string;
  now: number;
  canChange: boolean;
  onTouch: (chat: Chat) => void;
  onOpen: (chat: Chat) => void;
  onChange: (chat: Chat) => void;
  onMenu: (chat: Chat) => void;
}

interface ChatRowContentProps {
  chat: Chat;
  note: string;
  now: number;
  tone?: "new" | "earlier";
  tellsStatus?: boolean;
  onTouch?: (chat: Chat) => void;
  onOpen: (chat: Chat) => void;
  change?: DoneChange;
  onChange?: (chat: Chat) => void;
  onMenu?: (chat: Chat) => void;
}

const MARK_DONE: DoneChange = { label: "Mark done", swipeLabel: "Done", icon: "check", isDone: true };
const REOPEN: DoneChange = { label: "Reopen", swipeLabel: "Reopen", icon: "undo", isDone: false };
const DEFAULT_BRANCHES = ["main", "master"];
const ROW_PRESSED_SCALE = 1;
const CHANGE_ACTION = "change";

const SPOKEN_STATUS: Record<TaskStatus, string> = {
  permission: "Needs your OK",
  question: "Asked you a question",
  review: "Finished",
  running: "Running",
  failed: "Failed",
  done: "Done",
};

export function doneChangeOf(chat: Chat): DoneChange {
  return chat.state === "done" ? REOPEN : MARK_DONE;
}

function noteOf(chat: Chat, project: string): string {
  const branch = chat.branch && !DEFAULT_BRANCHES.includes(chat.branch) ? chat.branch : null;
  return [project, branch].filter(Boolean).join(" · ");
}

export function ChatRowContent({
  chat,
  note,
  now,
  tone,
  tellsStatus = false,
  onTouch,
  onOpen,
  change,
  onChange,
  onMenu,
}: ChatRowContentProps) {
  const title = displayTitle(chat.title);
  const isQuiet = tone === "earlier" || chat.state === "done";
  const needsYou = tone === "new" || chat.state === "review";
  const status = SPOKEN_STATUS[chat.state];
  const shownNote = tellsStatus ? [status, note].filter(Boolean).join(" · ") : note;

  function openMenu() {
    longPressHaptic();
    onMenu?.(chat);
  }

  function runAction(event: AccessibilityActionEvent) {
    if (event.nativeEvent.actionName === CHANGE_ACTION) onChange?.(chat);
  }

  return (
    <PressableScale
      style={styles.row}
      color={colors.background}
      pressedColor={colors.raised}
      pressedScale={ROW_PRESSED_SCALE}
      onPressIn={() => onTouch?.(chat)}
      onPress={() => onOpen(chat)}
      onLongPress={onMenu && openMenu}
      accessibilityLabel={[tone === "new" && "New", title, status, note, spokenTime(chat.updatedAt, now)]
        .filter(Boolean)
        .join(", ")}
      accessibilityActions={change && [{ name: CHANGE_ACTION, label: change.label }]}
      onAccessibilityAction={runAction}
    >
      <View style={tone === "earlier" && styles.earlierGlyph}>
        <RowGlyph status={chat.state} />
      </View>
      <View style={styles.text}>
        <View style={styles.firstLine}>
          <Text
            style={[
              styles.title,
              chat.state === "running" && styles.runningTitle,
              needsYou && styles.needsYouTitle,
              isQuiet && styles.doneTitle,
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text style={[styles.time, isQuiet && styles.quiet]}>{rowTime(chat.updatedAt, now)}</Text>
        </View>
        {shownNote ? (
          <Text style={[styles.note, isQuiet && styles.quiet]} numberOfLines={1}>
            {shownNote}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

export const ChatRow = memo(function ChatRow({
  chat,
  project,
  now,
  canChange,
  onTouch,
  onOpen,
  onChange,
  onMenu,
}: ChatRowProps) {
  const note = noteOf(chat, project);
  if (chat.state === "running") {
    return <ChatRowContent chat={chat} note={note} now={now} onTouch={onTouch} onOpen={onOpen} />;
  }
  const change = doneChangeOf(chat);
  return (
    <SwipeRow
      itemKey={chat.id}
      action={{ label: change.swipeLabel, icon: change.icon }}
      isEnabled={canChange}
      onSwipe={() => onChange(chat)}
    >
      <ChatRowContent
        chat={chat}
        note={note}
        now={now}
        onTouch={onTouch}
        onOpen={onOpen}
        change={canChange ? change : undefined}
        onChange={onChange}
        onMenu={canChange ? onMenu : undefined}
      />
    </SwipeRow>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingVertical: space.gutter,
    paddingHorizontal: space.page,
  },
  earlierGlyph: { opacity: 0.6 },
  text: { flex: 1, minHeight: GLYPH_COLUMN, justifyContent: "center" },
  firstLine: { flexDirection: "row", alignItems: "baseline", gap: space.md },
  title: { flex: 1, ...type.rowTitle, color: colors.text, fontWeight: "500" },
  needsYouTitle: { color: colors.bright, fontWeight: "600" },
  runningTitle: { color: colors.runningTitle },
  doneTitle: { color: colors.dim, fontWeight: "400" },
  time: { ...type.caption, color: colors.soft, fontVariant: ["tabular-nums"] },
  note: { ...type.label, color: colors.soft },
  quiet: { color: colors.dim },
});
