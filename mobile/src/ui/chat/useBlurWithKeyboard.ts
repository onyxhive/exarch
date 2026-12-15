import { useEffect } from "react";
import { Keyboard } from "react-native";

export function useBlurWithKeyboard(): void {
  useEffect(() => {
    const hiding = Keyboard.addListener("keyboardDidHide", () => Keyboard.dismiss());
    return () => hiding.remove();
  }, []);
}
