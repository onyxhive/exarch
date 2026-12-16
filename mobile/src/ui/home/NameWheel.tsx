import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Icon } from "@/ui/Icon";
import { colors, type } from "@/ui/theme";
import { CHROME_FONT_SCALE } from "./layout";
import type { WheelName } from "./useNameWheel";

interface NameWheelProps {
  names: readonly WheelName[];
  position: SharedValue<number>;
  presence: SharedValue<number>;
  rowHeight: number;
}

interface WheelRowProps {
  name: string;
  index: number;
  count: number;
  position: SharedValue<number>;
  rowHeight: number;
}

const CHEVRON_SIZE = 24;
const PAIR_CHEVRON_SIZE = 19;
const CHEVRON_STROKE = 2.2;
const PAIR_STROKE = 2.5;
const FAR_SHRINK = 0.12;
const EDGE_HEIGHT = 13;
const EDGE_SHOWS_AFTER = 0.15;

function ChevronPair({ hasPrevious, hasNext }: { hasPrevious: boolean; hasNext: boolean }) {
  return (
    <View style={styles.pair}>
      <View style={styles.up}>
        <Icon
          name="chevronDown"
          size={PAIR_CHEVRON_SIZE}
          strokeWidth={PAIR_STROKE}
          color={hasPrevious ? colors.soft : colors.outline}
        />
      </View>
      <View style={styles.down}>
        <Icon
          name="chevronDown"
          size={PAIR_CHEVRON_SIZE}
          strokeWidth={PAIR_STROKE}
          color={hasNext ? colors.soft : colors.outline}
        />
      </View>
    </View>
  );
}

function WheelRow({ name, index, count, position, rowHeight }: WheelRowProps) {
  const turning = useAnimatedStyle(() => {
    const distance = index - position.get();
    const farness = Math.min(1, Math.abs(distance));
    return {
      opacity: 1 - farness,
      transform: [{ translateY: distance * rowHeight }, { scale: 1 - farness * FAR_SHRINK }],
    };
  });

  return (
    <Animated.View style={[styles.row, { height: rowHeight }, turning]}>
      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
        {name}
      </Text>
      {count > 1 ? (
        <ChevronPair hasPrevious={index > 0} hasNext={index < count - 1} />
      ) : (
        <View style={styles.chevron}>
          <Icon name="chevronDown" size={CHEVRON_SIZE} strokeWidth={CHEVRON_STROKE} color={colors.soft} />
        </View>
      )}
    </Animated.View>
  );
}

export function NameWheel({ names, position, presence, rowHeight }: NameWheelProps) {
  const appearing = useAnimatedStyle(() => ({ opacity: presence.get() }));
  const softening = useAnimatedStyle(() => {
    const fromRest = Math.abs(position.get() - Math.round(position.get()));
    return { opacity: Math.min(1, fromRest / EDGE_SHOWS_AFTER) };
  });

  return (
    <Animated.View style={[styles.window, { height: rowHeight }, appearing]}>
      {names.map(({ id, name }, index) => (
        <WheelRow
          key={id}
          name={name}
          index={index}
          count={names.length}
          position={position}
          rowHeight={rowHeight}
        />
      ))}
      <Animated.View style={[StyleSheet.absoluteFill, softening]} pointerEvents="none">
        <View style={[styles.edge, styles.topEdge]} />
        <View style={[styles.edge, styles.bottomEdge]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  window: { alignSelf: "stretch", overflow: "hidden" },
  row: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    transformOrigin: "left center",
  },
  edge: { position: "absolute", left: 0, right: 0, height: EDGE_HEIGHT },
  topEdge: { top: 0, backgroundImage: `linear-gradient(to bottom, ${colors.background}, ${colors.backgroundClear})` },
  bottomEdge: { bottom: 0, backgroundImage: `linear-gradient(to top, ${colors.background}, ${colors.backgroundClear})` },
  name: { flexShrink: 1, ...type.workspaceTitle, color: colors.bright },
  chevron: { marginTop: 5 },
  pair: { width: PAIR_CHEVRON_SIZE, height: 27, marginTop: 3 },
  up: { position: "absolute", top: 0, transform: [{ rotate: "180deg" }] },
  down: { position: "absolute", bottom: 0 },
});
