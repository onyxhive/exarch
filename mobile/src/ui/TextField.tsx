import { useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { colors, fonts, radii, space, TOUCH_TARGET, type } from "./theme";

interface TextFieldProps extends Omit<TextInputProps, "style" | "placeholderTextColor"> {
  label?: string;
  hint?: string;
  minHeight?: number;
}

export function TextField({ label, hint, minHeight = TOUCH_TARGET, onFocus, onBlur, ...input }: TextFieldProps) {
  const [isFocused, setIsFocused] = useState(false);
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        {...input}
        style={[styles.input, { minHeight }, input.multiline && styles.multiline, isFocused && styles.focused]}
        placeholderTextColor={colors.placeholder}
        selectionColor={colors.selection}
        cursorColor={colors.foreground}
        accessibilityLabel={input.accessibilityLabel ?? label}
        accessibilityHint={input.accessibilityHint ?? hint}
        onFocus={(event) => {
          setIsFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setIsFocused(false);
          onBlur?.(event);
        }}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.sm },
  label: { ...type.label, color: colors.mutedForeground, fontWeight: "500" },
  input: {
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.card,
    color: colors.foreground,
    fontFamily: fonts.sans,
    fontSize: type.reading.fontSize,
  },
  multiline: { textAlignVertical: "top" },
  focused: { borderColor: colors.mutedForeground },
  hint: { ...type.caption, color: colors.secondaryLabel },
});
