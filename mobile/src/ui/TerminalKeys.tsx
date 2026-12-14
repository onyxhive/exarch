import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { EXTRA_KEYS, type ExtraKey } from "@/hive/terminalSession";
import { colors, fonts, radii, space, type } from "./theme";

const KEY_HEIGHT = 44;
const KEY_MIN_WIDTH = 44;

interface TerminalKeysProps {
  isControlArmed: boolean;
  isCopied: boolean;
  bottomInset: number;
  onKey: (key: ExtraKey) => void;
  onCopy: () => void;
  onPaste: () => void;
}

interface KeyCapProps {
  label: string;
  name: string;
  isActive?: boolean;
  onPress: () => void;
}

function KeyCap({ label, name, isActive = false, onPress }: KeyCapProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.key, isActive && styles.active, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: isActive }}
    >
      <Text style={[styles.label, isActive && styles.activeLabel]}>{label}</Text>
    </Pressable>
  );
}

export function TerminalKeys({ isControlArmed, isCopied, bottomInset, onKey, onCopy, onPaste }: TerminalKeysProps) {
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset }]}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {EXTRA_KEYS.map((key) => (
          <KeyCap
            key={key.name}
            label={key.label}
            name={key.name}
            isActive={key.kind === "control" && isControlArmed}
            onPress={() => onKey(key)}
          />
        ))}
        <View style={styles.divider} />
        <KeyCap label={isCopied ? "copied" : "copy"} name="Copy selection or screen" onPress={onCopy} />
        <KeyCap label="paste" name="Paste" onPress={onPaste} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  row: { alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xs },
  key: {
    minWidth: KEY_MIN_WIDTH,
    height: KEY_HEIGHT,
    paddingHorizontal: space.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.control,
    backgroundColor: colors.accent,
  },
  active: { backgroundColor: colors.primary },
  pressed: { backgroundColor: colors.pressed },
  label: { ...type.label, fontFamily: fonts.mono, color: colors.foreground },
  activeLabel: { color: colors.primaryForeground },
  divider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: "stretch",
    marginHorizontal: space.xs,
    backgroundColor: colors.border,
  },
});
