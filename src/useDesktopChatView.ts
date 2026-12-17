import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "./api";

function reportChatOnScreen(chatId: string | null) {
  void api.viewChatOnDesktop(chatId).catch(() => undefined);
}

export function useDesktopChatView(chatIdOnScreen: string | null) {
  const chatIdOnScreenRef = useRef(chatIdOnScreen);
  chatIdOnScreenRef.current = chatIdOnScreen;

  useEffect(() => reportChatOnScreen(chatIdOnScreen), [chatIdOnScreen]);

  useEffect(() => {
    const stopListening = getCurrentWindow().onFocusChanged(({ payload: isFocused }) => {
      if (isFocused) reportChatOnScreen(chatIdOnScreenRef.current);
    });
    return () => void stopListening.then((unlisten) => unlisten());
  }, []);
}
