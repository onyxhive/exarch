import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, shadows, sizes, TOUCH_TARGET } from "@/ui/theme";

interface GroupButton {
  readonly icon: IconName;
  readonly label: string;
  readonly hasDot?: boolean;
  readonly onPress: () => void;
}

const DOT_SIZE = 8;
const DOT_RING = 2;
const HIT_SLOP = { top: 4, bottom: 4 };

export function ButtonGroup({ buttons }: { buttons: readonly GroupButton[] }) {
  return (
    <View style={styles.group}>
      {buttons.map(({ icon, label, hasDot, onPress }) => (
        <PressableScale
          key={icon}
          style={styles.button}
          color={colors.raised}
          pressedColor={colors.raisedPressed}
          hitSlop={HIT_SLOP}
          accessibilityLabel={label}
          onPress={onPress}
        >
          <Icon name={icon} color={colors.bright} />
          {hasDot && <View style={styles.dot} />}
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: "row",
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
  },
  dot: {
    position: "absolute",
    top: 10,
    right: 13,
    width: DOT_SIZE + DOT_RING * 2,
    height: DOT_SIZE + DOT_RING * 2,
    borderRadius: radii.pill,
    borderWidth: DOT_RING,
    borderColor: colors.raised,
    backgroundColor: colors.call,
  },
  button: {
    width: TOUCH_TARGET,
    height: sizes.roundButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
});
