import { StyleSheet, TextInput, type TextInputProps } from "react-native";
import { colors, radii, space, type } from "@/ui/theme";

type NameFieldProps = Omit<TextInputProps, "style" | "placeholderTextColor" | "selectionColor" | "cursorColor">;

const HEIGHT = 60;

export function NameField(props: NameFieldProps) {
  return (
    <TextInput
      autoComplete="off"
      {...props}
      style={styles.field}
      placeholderTextColor={colors.dim}
      selectionColor={colors.selection}
      cursorColor={colors.bright}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: HEIGHT,
    paddingHorizontal: space.page,
    borderRadius: radii.card,
    backgroundColor: colors.well,
    color: colors.bright,
    fontFamily: type.action.fontFamily,
    fontSize: 19,
    fontWeight: "600",
  },
});
