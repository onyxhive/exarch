import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { displayTitle } from "@desktop/tasks";
import type { Chat } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { rowTime } from "@/hive/rowTime";
import { usePendingRequest } from "@/hive/usePendingRequest";
import { PressableScale } from "@/ui/PressableScale";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, motion, radii, shadows, space, type } from "@/ui/theme";
import type { RequestActions } from "./requestActions";
import { RequestBody, requestLead } from "./RequestBody";

interface RequestCardProps extends RequestActions {
  chat: Chat;
  client: HiveClient;
  project: string;
  now: number;
  isOnline: boolean;
  isOpen: boolean;
  onToggle: (chat: Chat) => void;
}

const SIGNAL_SIZE = 14;
const HEAD_PRESSED_SCALE = 0.985;
const appearing = FadeIn.duration(motion.durations.fadeIn);

export function RequestCard({ chat, client, project, now, isOnline, isOpen, onToggle, ...actions }: RequestCardProps) {
  const { request, isCurrent } = usePendingRequest(client, chat);
  const title = displayTitle(chat.title);
  const isCommand = request?.isCommand ?? false;
  return (
    <View style={[styles.card, isOpen && styles.open]}>
      <PressableScale
        style={styles.head}
        pressedScale={HEAD_PRESSED_SCALE}
        onPress={() => onToggle(chat)}
        onLongPress={() => actions.onOpen(chat)}
        accessibilityLabel={`${title}, ${requestLead(chat)}`}
        accessibilityState={{ expanded: isOpen }}
      >
        <View style={styles.titleRow}>
          <Text style={[styles.title, isOpen && styles.openTitle]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.time}>{rowTime(chat.updatedAt, now)}</Text>
        </View>
        {!isOpen && (
          <View style={styles.line}>
            <StatusGlyph status={chat.state} size={SIGNAL_SIZE} />
            {chat.state === "permission" && <Text style={styles.lead}>Needs your OK</Text>}
            <Text style={[styles.detail, isCommand && styles.command]} numberOfLines={1}>
              {request?.text ?? project}
            </Text>
          </View>
        )}
      </PressableScale>
      {isOpen && (
        <Animated.View entering={appearing}>
          <RequestBody
            chat={chat}
            project={project}
            request={request}
            isCurrent={isCurrent}
            isOnline={isOnline}
            {...actions}
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: space.gutter,
    marginBottom: 7,
    paddingVertical: space.sm,
    paddingHorizontal: 14,
    borderRadius: radii.menu,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
  },
  open: { paddingBottom: 14, borderRadius: radii.request, backgroundColor: colors.stackFront },
  head: { minHeight: 46, justifyContent: "center", paddingHorizontal: space.xs },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  title: { flex: 1, ...type.rowTitle, fontSize: 16.5, lineHeight: 24, color: colors.bright, fontWeight: "600" },
  openTitle: type.subhead,
  time: { ...type.caption, color: colors.soft, fontVariant: ["tabular-nums"] },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingBottom: space.xs },
  lead: { ...type.label, color: colors.text },
  detail: { flex: 1, ...type.label, color: colors.soft },
  command: { ...type.code, letterSpacing: 0.3 },
});
