import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Text, type TextProps } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

const MESSAGES_SETTLE_MS = 600;

const SelectionContext = createContext(true);

export function SelectionWhileKeyboardClosed({ children }: { children: ReactNode }) {
  const isKeyboardOpen = useKeyboardState(({ isVisible }) => isVisible);
  const [hasSettled, setHasSettled] = useState(true);

  useEffect(() => {
    if (isKeyboardOpen) {
      setHasSettled(false);
      return;
    }
    const settling = setTimeout(() => setHasSettled(true), MESSAGES_SETTLE_MS);
    return () => clearTimeout(settling);
  }, [isKeyboardOpen]);

  return <SelectionContext value={!isKeyboardOpen && hasSettled}>{children}</SelectionContext>;
}

export function WithoutSelection({ children }: { children: ReactNode }) {
  return <SelectionContext value={false}>{children}</SelectionContext>;
}

export function SelectableText(props: Omit<TextProps, "selectable">) {
  const isSelectable = useContext(SelectionContext);
  return <Text {...props} selectable={isSelectable} />;
}
