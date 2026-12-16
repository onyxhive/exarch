import { StyleSheet, Text, View } from "react-native";
import { useIsFocused } from "expo-router";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { AwakeContext } from "@/hive/AwakeContext";
import { WorkingMark } from "../ExarchMark";
import { colors, fonts, motion, type } from "../theme";
import { useNow } from "../useNow";
import { chatSizes } from "./chatTheme";
import { CopyReply } from "./CopyReply";
import type { Reply } from "./turnReplies";
import { elapsedWords } from "./words";

interface WorkingLineProps {
  isWorking: boolean;
  label: string;
  startedAt: number | null;
  reply: Reply | null;
}

const SECOND_MS = 1000;
const MARK_WIDTH = 30;
const LINE_HEIGHT = 24;

const appearing = FadeIn.duration(motion.durations.fadeIn);
const leaving = FadeOut.duration(motion.durations.fadeIn);

function Elapsed({ startedAt }: { startedAt: number }) {
  const now = useNow(SECOND_MS);
  return <Text style={styles.time}>{elapsedWords(now - startedAt)}</Text>;
}

export function WorkingLine({ isWorking, label, startedAt, reply }: WorkingLineProps) {
  const isAwake = useIsFocused();

  return (
    <View style={styles.line}>
      {isWorking && (
        <Animated.View style={styles.working} entering={appearing} exiting={leaving}>
          <WorkingMark isMoving={isAwake} width={MARK_WIDTH} />
          <Text style={styles.label} numberOfLines={1} accessibilityLiveRegion="polite">
            {label}
          </Text>
          <AwakeContext value={isAwake}>
            {startedAt !== null && <Elapsed startedAt={startedAt} />}
          </AwakeContext>
        </Animated.View>
      )}
      {!isWorking && reply !== null && (
        <Animated.View entering={appearing} exiting={leaving}>
          <CopyReply text={reply.text} happenedAt={reply.happenedAt} />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    height: LINE_HEIGHT,
    marginTop: 22,
    paddingHorizontal: chatSizes.threadInset,
  },
  working: { flex: 1, flexDirection: "row", alignItems: "center", gap: 13 },
  label: { flex: 1, ...type.rowTitle, color: colors.text },
  time: { ...type.label, fontFamily: fonts.mono, color: colors.soft },
});
