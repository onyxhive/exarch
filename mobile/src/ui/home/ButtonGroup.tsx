import type { Ref } from "react";
import { StyleSheet, View, type HostInstance } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, shadows, sizes, TOUCH_TARGET } from "@/ui/theme";

export interface GroupButton {
  readonly ref?: Ref<HostInstance>;
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
}

const HIT_SLOP = { top: 4, bottom: 4 };

export function ButtonGroup({ buttons }: { buttons: readonly GroupButton[] }) {
  return (
    <View style={styles.group}>
      {buttons.map(({ ref, icon, label, onPress }) => (
        <PressableScale
          key={label}
          ref={ref}
          style={styles.button}
          color={colors.raised}
          pressedColor={colors.raisedPressed}
          hitSlop={HIT_SLOP}
          accessibilityLabel={label}
          onPress={onPress}
        >
          <Icon name={icon} color={colors.bright} />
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
  button: {
    width: TOUCH_TARGET,
    height: sizes.roundButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
});
