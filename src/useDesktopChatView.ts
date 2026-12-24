import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "./api";
import { onActiveMachineReconnected, onLeavingMachine } from "./machines";
import { isWindowFocused } from "./systemNotifications";

function reportChatOnScreen(chatId: string | null) {
  void api.viewChatOnDesktop(chatId).catch(() => undefined);
}

onLeavingMachine(() => reportChatOnScreen(null));

export function useDesktopChatView(chatIdOnScreen: string | null) {
  const chatIdOnScreenRef = useRef(chatIdOnScreen);
  chatIdOnScreenRef.current = chatIdOnScreen;

  useEffect(() => reportChatOnScreen(isWindowFocused() ? chatIdOnScreen : null), [chatIdOnScreen]);

  useEffect(
    () => onActiveMachineReconnected(() => reportChatOnScreen(isWindowFocused() ? chatIdOnScreenRef.current : null)),
    [],
  );

  useEffect(() => {
    const stopListening = getCurrentWindow().onFocusChanged(({ payload: isFocused }) => {
      reportChatOnScreen(isFocused ? chatIdOnScreenRef.current : null);
    });
    return () => void stopListening.then((unlisten) => unlisten());
  }, []);
}
