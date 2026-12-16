import { useRef } from "react";
import { Keyboard, type GestureResponderEvent, type ViewProps } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";

const TAP_SLOP = 10;

type TapResponder = Pick<ViewProps, "onStartShouldSetResponder" | "onResponderGrant" | "onResponderRelease">;

export function useTapToCloseKeyboard(): TapResponder {
  const start = useRef({ x: 0, y: 0 });

  function remember({ nativeEvent }: GestureResponderEvent) {
    start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
  }

  function closeAfterTap({ nativeEvent }: GestureResponderEvent) {
    const moved = Math.hypot(nativeEvent.pageX - start.current.x, nativeEvent.pageY - start.current.y);
    if (moved <= TAP_SLOP) Keyboard.dismiss();
  }

  return {
    onStartShouldSetResponder: () => KeyboardController.isVisible(),
    onResponderGrant: remember,
    onResponderRelease: closeAfterTap,
  };
}
