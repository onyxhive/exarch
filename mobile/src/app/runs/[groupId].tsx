import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useChat } from "@/hive/chats";
import type { HiveClient } from "@/hive/client";
import { useHive, useHiveStatus } from "@/hive/connections";
import {
  canRetry,
  chatIdOf,
  describeTally,
  RUN_STATUS_LABEL,
  runStatusOf,
  type FanOutRun,
  type RunStatus,
} from "@/hive/fanOut";
import { noteChatState, retryRun, useFanOutGroup } from "@/hive/fanOutGroups";
import { Button } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { Icon } from "@/ui/Icon";
import { colors, HIVE_STATUS_LABEL, radii, sizes, space, type } from "@/ui/theme";

const RETRY_MIN_WIDTH = 88;
const RUN_STATUS_COLOR: Record<RunStatus, string> = {
  waiting: colors.approval,
  running: colors.working,
  starting: colors.secondaryLabel,
  notStarted: colors.error,
  failed: colors.failed,
  done: colors.success,
};

interface RunProps {
  groupId: string;
  run: FanOutRun;
  isLast: boolean;
}

interface RunLineProps extends RunProps {
  connectionNote: string | null;
}

function openChat(hiveId: string, chatId: string) {
  router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId, chatId } });
}

function RunLine({ groupId, run, isLast, connectionNote }: RunLineProps) {
  const { target, progress } = run;
  const status = runStatusOf(progress);
  const chatId = chatIdOf(progress);
  const statusText = connectionNote ? `${RUN_STATUS_LABEL[status]} · ${connectionNote}` : RUN_STATUS_LABEL[status];

  return (
    <View style={[styles.run, !isLast && styles.divider]}>
      <Pressable
        style={({ pressed }) => [styles.runMain, pressed && chatId !== null && styles.pressed]}
        disabled={chatId === null}
        onPress={() => chatId && openChat(target.hiveId, chatId)}
        accessibilityRole="button"
        accessibilityHint={chatId ? "Opens this machine's session" : undefined}
      >
        <Dot color={RUN_STATUS_COLOR[status]} />
        <View style={styles.runText}>
          <Text style={styles.machine} numberOfLines={1}>
            {target.hiveName}
          </Text>
          <Text style={styles.detail} numberOfLines={1}>
            <Text style={{ color: RUN_STATUS_COLOR[status] }}>{statusText}</Text>
            {`  ${target.projectName}`}
          </Text>
          {progress.phase === "notStarted" && (
            <Text style={styles.problem} numberOfLines={3}>
              {progress.problem}
            </Text>
          )}
        </View>
        {chatId !== null && <Icon name="chevronRight" color={colors.mutedForeground} />}
      </Pressable>
      {canRetry(progress) && (
        <Button label="Retry" onPress={() => retryRun(groupId, target.hiveId)} style={styles.retry} />
      )}
    </View>
  );
}

function FollowedRun({ client, chatId, ...props }: RunProps & { client: HiveClient; chatId: string }) {
  const status = useHiveStatus(client);
  const { chat } = useChat(client, chatId);
  const state = chat?.state;
  const { groupId, run } = props;

  useEffect(() => {
    if (state) noteChatState(groupId, run.target.hiveId, state);
  }, [groupId, run.target.hiveId, state]);

  return <RunLine {...props} connectionNote={status === "online" ? null : HIVE_STATUS_LABEL[status]} />;
}

function RunRow(props: RunProps) {
  const connection = useHive(props.run.target.hiveId);
  const { progress } = props.run;
  if (!connection) return <RunLine {...props} connectionNote="Removed from the phone" />;
  if (progress.phase !== "started") return <RunLine {...props} connectionNote={null} />;
  return (
    <FollowedRun key={connection.connectionId} {...props} client={connection.client} chatId={progress.chatId} />
  );
}

export default function FanOutGroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const group = useFanOutGroup(groupId);
  const insets = useSafeAreaInsets();
  if (!group) return <Text style={styles.missing}>This run is no longer on the phone.</Text>;

  return (
    <>
      <Stack.Screen options={{ title: group.title }} />
      <ScrollView contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + space.xl }]}>
        <Text style={styles.prompt} numberOfLines={6}>
          {group.prompt}
        </Text>
        <Text style={styles.tally}>{describeTally(group)}</Text>
        <View style={styles.group}>
          {group.runs.map((run, index) => (
            <RunRow key={run.target.hiveId} groupId={group.id} run={run} isLast={index === group.runs.length - 1} />
          ))}
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.md, padding: space.lg },
  prompt: { ...type.body, color: colors.foreground },
  tally: { ...type.label, color: colors.secondaryLabel },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  run: { flexDirection: "row", alignItems: "center", paddingRight: space.md },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  runMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.pressed },
  runText: { flex: 1, gap: 2 },
  machine: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  detail: { ...type.label, color: colors.secondaryLabel },
  problem: { ...type.label, color: colors.error },
  retry: { minWidth: RETRY_MIN_WIDTH },
  missing: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
