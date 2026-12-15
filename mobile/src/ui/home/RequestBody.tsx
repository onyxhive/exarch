import { StyleSheet, Text, View } from "react-native";
import type { Chat, FeedItem } from "@desktop/types";
import { isTooLongToJudge, type PendingRequest } from "@/hive/pendingRequests";
import { lightHaptic } from "@/ui/haptics";
import { StatusGlyph } from "@/ui/StatusGlyph";
import { colors, space, type } from "@/ui/theme";
import { CardButton } from "./CardButton";
import { QuestionBody } from "./QuestionBody";
import type { RequestActions } from "./requestActions";

type PermissionItem = Extract<FeedItem, { kind: "permission" }>;

interface RequestBodyProps extends RequestActions {
  chat: Chat;
  project: string;
  request: PendingRequest | null;
  isCurrent: boolean;
  isOnline: boolean;
}

interface PermissionBodyProps {
  item: PermissionItem;
  isEnabled: boolean;
  onOpen: () => void;
  onDecide: (decision: "once" | "deny") => void;
}

const SIGNAL_SIZE = 16;
const CLIPPED_LINES = 6;

export function requestLead(chat: Chat): string {
  return chat.state === "question" ? "Asked you a question" : "Needs your OK";
}

function PermissionBody({ item, isEnabled, onOpen, onDecide }: PermissionBodyProps) {
  const isTooLong = isTooLongToJudge(item.target);

  function decide(decision: "once" | "deny") {
    lightHaptic();
    onDecide(decision);
  }

  return (
    <View>
      {!item.isShell && <Text style={styles.wish}>{`Wants to ${item.action}`}</Text>}
      {item.target ? (
        <View style={[styles.command, !item.isShell && styles.commandAfterWish]}>
          <Text style={styles.commandText} numberOfLines={isTooLong ? CLIPPED_LINES : undefined}>
            {item.target}
          </Text>
        </View>
      ) : null}
      <View style={styles.actions}>
        {isTooLong ? (
          <CardButton label="Open chat to decide" isMain isWide onPress={onOpen} />
        ) : (
          <>
            <CardButton label="Decline" isDisabled={!isEnabled} onPress={() => decide("deny")} />
            <CardButton label="Allow" isMain isWide isDisabled={!isEnabled} onPress={() => decide("once")} />
          </>
        )}
      </View>
    </View>
  );
}

function UnknownBody({ isOnline, onOpen }: { isOnline: boolean; onOpen: () => void }) {
  return (
    <View>
      <View style={styles.command}>
        <Text style={[styles.commandText, styles.waiting]}>
          {isOnline ? "Open the chat to see the request" : "Shown when the machine is back online"}
        </Text>
      </View>
      <View style={styles.actions}>
        <CardButton label="Open chat" isWide onPress={onOpen} />
      </View>
    </View>
  );
}

export function RequestBody({
  chat,
  project,
  request,
  isCurrent,
  isOnline,
  onOpen,
  onDecide,
  onAnswer,
}: RequestBodyProps) {
  const item = request?.item;
  const canAnswer = isOnline && isCurrent;
  const openChat = () => onOpen(chat);
  return (
    <View>
      <View style={styles.lead}>
        <StatusGlyph status={chat.state} size={SIGNAL_SIZE} />
        <Text style={styles.leadText} numberOfLines={2}>
          {project ? `${requestLead(chat)} in ${project}` : requestLead(chat)}
        </Text>
      </View>
      {!item && <UnknownBody isOnline={isOnline} onOpen={openChat} />}
      {item?.kind === "permission" && (
        <PermissionBody
          key={item.requestId}
          item={item}
          isEnabled={canAnswer}
          onOpen={openChat}
          onDecide={(decision) => onDecide(chat, item.requestId, decision)}
        />
      )}
      {item?.kind === "question" && (
        <QuestionBody
          key={item.requestId}
          item={item}
          isEnabled={canAnswer}
          onOpen={openChat}
          onAnswer={(answers) => onAnswer(chat, item.requestId, answers)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.xs },
  leadText: { flex: 1, ...type.body, color: colors.text },
  wish: { ...type.body, color: colors.bright, fontWeight: "600", paddingTop: space.md, paddingHorizontal: space.xs },
  command: {
    marginTop: 13,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: colors.well,
  },
  commandAfterWish: { marginTop: space.gutter },
  commandText: { ...type.command, color: colors.bright },
  waiting: { color: colors.soft },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.md },
});
