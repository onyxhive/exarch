import { useEffect, useState } from "react";
import { StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { setStringAsync } from "expo-clipboard";
import { lightHaptic } from "../haptics";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, radii, sizes, type } from "../theme";

const COPIED_MS = 1600;
const ICON_SIZE = 19;
const CHECK_STROKE = 2.2;

interface CopyButtonProps {
  text: string;
  label: string;
  style?: StyleProp<ViewStyle>;
}

export function CopyButton({ text, label, style }: CopyButtonProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const isCopied = copied === text;

  useEffect(() => {
    if (copied === null) return;
    const forgetting = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(forgetting);
  }, [copied]);

  async function copy() {
    await setStringAsync(text);
    lightHaptic();
    setCopied(text);
  }

  return (
    <PressableScale
      style={[styles.button, style]}
      onPress={() => void copy()}
      accessibilityLabel={isCopied ? "Copied" : label}
    >
      {isCopied && <Text style={styles.copied}>Copied</Text>}
      <Icon
        name={isCopied ? "check" : "copy"}
        size={ICON_SIZE}
        strokeWidth={isCopied ? CHECK_STROKE : undefined}
        color={isCopied ? colors.bright : colors.soft}
      />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minWidth: sizes.statusRow,
    height: sizes.statusRow,
    paddingHorizontal: 12,
    borderRadius: radii.control,
  },
  copied: { ...type.label, color: colors.bright, fontWeight: "500" },
});
