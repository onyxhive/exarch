import { createContext, useContext } from "react";
import { Text, type TextProps } from "react-native";

export const KeyboardOpenContext = createContext(false);

export function SelectableText(props: Omit<TextProps, "selectable">) {
  const isKeyboardOpen = useContext(KeyboardOpenContext);
  return <Text {...props} selectable={!isKeyboardOpen} />;
}
