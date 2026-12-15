import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { WorkingMark } from "../ExarchMark";
import { colors, fonts, motion, type } from "../theme";
import { useNow } from "../useNow";
import { chatSizes } from "./chatTheme";
import { CopyReply } from "./CopyReply";
import { elapsedWords } from "./words";

interface WorkingLineProps {
  isWorking: boolean;
  label: string;
  startedAt: number | null;
  reply: string | null;
}

const SECOND_MS = 1000;
const MARK_WIDTH = 30;

const appearing = FadeIn.duration(motion.durations.fadeIn);
const leaving = FadeOut.duration(motion.durations.fadeIn);

function Elapsed({ startedAt }: { startedAt: number }) {
  const now = useNow(SECOND_MS);
  return <Text style={styles.time}>{elapsedWords(now - startedAt)}</Text>;
}

export function WorkingLine({ isWorking, label, startedAt, reply }: WorkingLineProps) {
  return (
    <View style={styles.line}>
      <WorkingMark isWorking={isWorking} width={MARK_WIDTH} />
      {isWorking && (
        <Animated.View style={styles.words} entering={appearing} exiting={leaving}>
          <Text style={styles.label} numberOfLines={1} accessibilityLiveRegion="polite">
            {label}
          </Text>
          {startedAt !== null && <Elapsed startedAt={startedAt} />}
        </Animated.View>
      )}
      {reply !== null && (
        <Animated.View entering={appearing}>
          <CopyReply text={reply} />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 24,
    marginTop: 22,
    paddingHorizontal: chatSizes.threadInset,
  },
  words: { flex: 1, flexDirection: "row", alignItems: "center", gap: 13 },
  label: { flex: 1, ...type.rowTitle, color: colors.text },
  time: { ...type.label, fontFamily: fonts.mono, color: colors.soft },
});
