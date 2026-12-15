import { StyleSheet, Text, View } from "react-native";
import { displayTitle } from "@desktop/tasks";
import type { Chat } from "@desktop/types";
import { rowTime } from "@/hive/rowTime";
import { PressableScale } from "@/ui/PressableScale";
import { colors, space, type } from "@/ui/theme";

interface RequestTitleProps {
  chat: Chat;
  now: number;
  onOpen: (chat: Chat) => void;
}

export function RequestTitle({ chat, now, onOpen }: RequestTitleProps) {
  return (
    <View style={styles.row}>
      <PressableScale
        style={styles.target}
        onPress={() => onOpen(chat)}
        accessibilityHint="Opens the chat"
      >
        <Text style={styles.title} numberOfLines={1}>
          {displayTitle(chat.title)}
        </Text>
      </PressableScale>
      <Text style={styles.time}>{rowTime(chat.updatedAt, now)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.xs },
  target: { flex: 1, minHeight: 40, justifyContent: "center" },
  title: { ...type.subhead, color: colors.bright, fontWeight: "600" },
  time: { ...type.caption, color: colors.soft, fontVariant: ["tabular-nums"] },
});
