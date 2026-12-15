import { StyleSheet, Text } from "react-native";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, space, TOUCH_TARGET, type } from "@/ui/theme";

interface CardButtonProps {
  label: string;
  isMain?: boolean;
  isWide?: boolean;
  isDisabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
}

const SIDE_PADDING = 22;

export function CardButton({ label, isMain, isWide, isDisabled, onPress, ...accessibility }: CardButtonProps) {
  return (
    <PressableScale
      style={[styles.button, isWide && styles.wide, isDisabled && styles.disabled]}
      color={isMain ? colors.bright : colors.control}
      pressedColor={isMain ? colors.brightPressed : colors.floatPressed}
      disabled={isDisabled}
      accessibilityState={{ disabled: isDisabled }}
      onPress={onPress}
      {...accessibility}
    >
      <Text style={[styles.label, isMain && styles.mainLabel]}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SIDE_PADDING,
    paddingVertical: space.sm,
    borderRadius: radii.bubble,
  },
  wide: { flex: 1 },
  disabled: { opacity: 0.45 },
  label: { ...type.rowTitle, color: colors.bright, fontWeight: "600", textAlign: "center" },
  mainLabel: { color: colors.ink },
});
