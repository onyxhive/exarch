import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

const SHOW_EVENT = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
const HIDE_EVENT = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

export function useKeyboardVisible(): boolean {
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener(SHOW_EVENT, () => setIsVisible(true));
    const hidden = Keyboard.addListener(HIDE_EVENT, () => setIsVisible(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return isVisible;
}
