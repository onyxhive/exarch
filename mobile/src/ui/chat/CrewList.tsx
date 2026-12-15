import { StyleSheet, Text, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { agentElapsedMs } from "@/hive/chatAgents";
import { PressableScale } from "../PressableScale";
import { StatusGlyph } from "../StatusGlyph";
import { colors, fonts, motion, radii, type } from "../theme";
import { useNow } from "../useNow";
import { doingNow, type AgentState, type CrewMate } from "./crew";
import { elapsedWords } from "./words";

interface CrewListProps {
  crew: readonly CrewMate[];
  pressedColor: string;
  onOpen: (agentId: string) => void;
}

const SECOND_MS = 1000;
const ASK_SIZE = 18;
const SIGN_SIZE = 20;
const ROW_PRESSED_SCALE = 1;
const reordering = LinearTransition.duration(motion.durations.reorder);

function AgentSign({ state }: { state: AgentState }) {
  if (state === "running") return <View style={styles.runningDot} />;
  if (state === "approval") return <StatusGlyph status="permission" size={ASK_SIZE} />;
  return <StatusGlyph status={state === "failed" ? "failed" : "done"} size={SIGN_SIZE} />;
}

function AgentRow({ mate, now, pressedColor, onOpen }: Omit<CrewListProps, "crew"> & { mate: CrewMate; now: number }) {
  const { agent, state } = mate;
  const elapsed = agentElapsedMs(agent, now);
  const isQuiet = state === "finished" || state === "stopped";
  return (
    <PressableScale
      style={styles.row}
      pressedColor={pressedColor}
      pressedScale={ROW_PRESSED_SCALE}
      onPress={() => onOpen(agent.id)}
      accessibilityLabel={`${agent.title}, ${doingNow(mate)}`}
    >
      <View style={styles.sign}>
        <AgentSign state={state} />
      </View>
      <View style={styles.words}>
        <View style={styles.titleLine}>
          <Text style={[styles.title, isQuiet && styles.quietTitle]} numberOfLines={1}>
            {agent.title}
          </Text>
          {elapsed !== null && <Text style={styles.time}>{elapsedWords(elapsed)}</Text>}
        </View>
        <Text
          style={[styles.doing, state === "failed" && styles.failed, state === "approval" && styles.asking]}
          numberOfLines={1}
        >
          {doingNow(mate)}
        </Text>
      </View>
    </PressableScale>
  );
}

export function CrewList({ crew, pressedColor, onOpen }: CrewListProps) {
  const now = useNow(SECOND_MS);
  return crew.map((mate) => (
    <Animated.View key={mate.agent.id} layout={reordering}>
      <AgentRow mate={mate} now={now} pressedColor={pressedColor} onOpen={onOpen} />
    </Animated.View>
  ));
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 11,
    minHeight: 56,
    paddingVertical: 6,
    paddingLeft: 11,
    paddingRight: 13,
    borderRadius: radii.card,
  },
  sign: { width: 20, alignItems: "center", justifyContent: "center" },
  runningDot: { width: 7, height: 7, borderRadius: radii.pill, backgroundColor: colors.mark },
  words: { flex: 1, justifyContent: "center" },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 11 },
  title: { flex: 1, ...type.body, fontSize: 15.5, color: colors.bright, fontWeight: "500" },
  quietTitle: { color: colors.text },
  time: { ...type.label, fontFamily: fonts.mono, lineHeight: 21, color: colors.soft },
  doing: { ...type.label, color: colors.soft },
  failed: { color: colors.bad },
  asking: { color: colors.bright },
});
