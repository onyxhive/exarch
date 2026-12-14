import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { Icon, type IconName } from "./Icon";
import { colors, radii, space, TOUCH_TARGET, type } from "./theme";

type ButtonTone = "primary" | "secondary" | "danger";

interface ButtonProps {
  label: string;
  tone?: ButtonTone;
  isDisabled?: boolean;
  isBusy?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}

const LABEL_COLOR: Record<ButtonTone, string> = {
  primary: colors.primaryForeground,
  secondary: colors.foreground,
  danger: colors.error,
};

export function Button({ label, tone = "secondary", isDisabled, isBusy, accessibilityHint, style, onPress }: ButtonProps) {
  const isInert = isDisabled || isBusy;
  return (
    <Pressable
      style={({ pressed }) => [
        styles.button,
        tone === "primary" && styles.primary,
        tone === "secondary" && styles.secondary,
        pressed && (tone === "primary" ? styles.primaryPressed : styles.pressed),
        isDisabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={isInert}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isInert, busy: isBusy }}
    >
      {isBusy && <ActivityIndicator size="small" color={LABEL_COLOR[tone]} />}
      <Text style={[styles.label, { color: LABEL_COLOR[tone] }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

interface IconButtonProps {
  icon: IconName;
  label: string;
  color?: string;
  isDisabled?: boolean;
  onPress: () => void;
}

export function IconButton({ icon, label, color, isDisabled, onPress }: IconButtonProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed, isDisabled && styles.disabled]}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled }}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.control,
  },
  primary: { backgroundColor: colors.primary },
  primaryPressed: { opacity: 0.85 },
  secondary: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.input, backgroundColor: colors.accent },
  pressed: { backgroundColor: colors.pressed },
  disabled: { opacity: 0.4 },
  label: { ...type.body, fontWeight: "600", textAlign: "center" },
  iconButton: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
});
