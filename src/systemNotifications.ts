import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import type { TaskStatus } from "./types";

const GRANTED = "granted";

const SYSTEM_NOTIFICATION_BODIES: Partial<Record<TaskStatus, string>> = {
  permission: "Needs your approval",
  question: "Asked a question",
  review: "Finished",
  failed: "Failed",
};

let isFocused = document.hasFocus();
let notifiedChatId: string | null = null;

export function isWindowFocused(): boolean {
  return isFocused;
}

export async function canSendSystemNotifications(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === GRANTED;
}

export function notifySystem(chatId: string, title: string, state: TaskStatus) {
  const body = SYSTEM_NOTIFICATION_BODIES[state];
  if (!body) return;
  notifiedChatId = chatId;
  sendNotification({ title, body });
}

export function watchWindowFocus(onReturnToNotifiedChat: (chatId: string) => void): () => void {
  const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => {
    isFocused = payload;
    if (!payload || !notifiedChatId) return;
    onReturnToNotifiedChat(notifiedChatId);
    notifiedChatId = null;
  });
  return () => void unlisten.then((stop) => stop());
}
