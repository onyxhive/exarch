import type { Ref } from "react";
import { StyleSheet, type HostInstance } from "react-native";
import { Icon, type IconName } from "./Icon";
import { PressableScale } from "./PressableScale";
import { colors, radii, shadows, sizes } from "./theme";

const HIT_SLOP = 4;

interface RoundButtonProps {
  ref?: Ref<HostInstance>;
  icon: IconName;
  label: string;
  onPress: () => void;
}

export function RoundButton({ ref, icon, label, onPress }: RoundButtonProps) {
  return (
    <PressableScale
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
  );
}

const styles = StyleSheet.create({
  button: {
    width: sizes.roundButton,
    height: sizes.roundButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    boxShadow: shadows.raised,
  },
});
