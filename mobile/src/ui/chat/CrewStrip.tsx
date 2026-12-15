import { useEffect } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Icon } from "../Icon";
import { timings } from "../motion";
import { PressableScale } from "../PressableScale";
import { colors, type } from "../theme";
import { crewSummary, type CrewMate, type SummaryPart } from "./crew";
import { CrewList } from "./CrewList";

interface CrewStripProps {
  crew: readonly CrewMate[];
  isOpen: boolean;
  isAsking: boolean;
  onToggle: () => void;
  onOpenAgent: (agentId: string) => void;
}

const CHEVRON_SIZE = 20;
const HALF_TURN = 180;
const STRIP_PRESSED_SCALE = 1;
const LIST_HEIGHT = 261;
const ASKING_LIST_HEIGHT = 174;
const TONE_COLORS: Readonly<Record<SummaryPart["tone"], string>> = {
  bright: colors.bright,
  soft: colors.soft,
  bad: colors.bad,
};

export function CrewStrip({ crew, isOpen, isAsking, onToggle, onOpenAgent }: CrewStripProps) {
  const parts = crewSummary(crew);
  const turn = useSharedValue(isOpen ? 0 : HALF_TURN);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));

  useEffect(() => {
    turn.set(withTiming(isOpen ? 0 : HALF_TURN, timings.slideOff));
  }, [isOpen, turn]);

  return (
    <View>
      {isOpen && (
        <ScrollView
          style={{ maxHeight: isAsking ? ASKING_LIST_HEIGHT : LIST_HEIGHT }}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
        >
          <CrewList crew={crew} pressedColor={colors.floatPressed} onOpen={onOpenAgent} />
        </ScrollView>
      )}
      <PressableScale
        style={styles.strip}
        pressedColor={colors.floatPressed}
        pressedScale={STRIP_PRESSED_SCALE}
        onPress={onToggle}
        accessibilityLabel={parts.map((part) => part.text).join(", ")}
        accessibilityHint={isOpen ? "Hides the agents" : "Shows the agents"}
        accessibilityState={{ expanded: isOpen }}
      >
        <Text style={styles.summary} numberOfLines={1}>
          {parts.map((part, index) => (
            <Text key={part.tone + part.text} style={{ color: TONE_COLORS[part.tone] }}>
              {index > 0 && <Text style={styles.separator}>{"  ·  "}</Text>}
              {part.text}
            </Text>
          ))}
        </Text>
        <Animated.View style={chevron}>
          <Icon name="chevronDown" size={CHEVRON_SIZE} color={colors.soft} />
        </Animated.View>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 7, paddingHorizontal: 7, paddingBottom: 8 },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 46,
    paddingLeft: 21,
    paddingRight: 17,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  summary: { flex: 1, ...type.body, fontWeight: "500" },
  separator: { color: colors.soft },
});
