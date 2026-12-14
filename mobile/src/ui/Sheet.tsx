import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "./Icon";
import { colors, radii, sizes, space, TOUCH_TARGET, type } from "./theme";

interface SheetProps {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
}

interface SheetOptionProps {
  label: string;
  description?: string;
  leading?: ReactNode;
  isSelected?: boolean;
  onPress: () => void;
}

export function Sheet({ title, isOpen, onClose, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.sm }]} accessibilityViewIsModal>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </View>
      </View>
    </Modal>
  );
}

export function SheetOption({ label, description, leading, isSelected, onPress }: SheetOptionProps) {
  const isChoice = isSelected !== undefined;
  return (
    <Pressable
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
      onPress={onPress}
      role={isChoice ? "radio" : "button"}
      aria-checked={isChoice ? isSelected : undefined}
    >
      {leading}
      <View style={styles.optionText}>
        <Text style={[styles.optionLabel, isSelected && styles.optionSelected]}>{label}</Text>
        {description ? <Text style={styles.optionDescription}>{description}</Text> : null}
      </View>
      {isSelected && <Icon name="check" color={colors.primary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scrim },
  sheet: {
    maxHeight: "70%",
    borderTopLeftRadius: radii.bubble,
    borderTopRightRadius: radii.bubble,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  handle: {
    alignSelf: "center",
    width: sizes.sheetHandle,
    height: space.xs,
    marginTop: space.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.input,
  },
  title: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.sm,
    ...type.label,
    color: colors.mutedForeground,
    fontWeight: "600",
  },
  pressed: { backgroundColor: colors.pressed },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET + space.xs,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { ...type.body, fontSize: 16, color: colors.foreground },
  optionSelected: { fontWeight: "600" },
  optionDescription: { ...type.label, color: colors.mutedForeground },
});
