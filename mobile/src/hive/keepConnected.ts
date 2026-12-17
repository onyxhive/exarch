import { AppState, Platform } from "react-native";
import BackgroundService, { type BackgroundTaskOptions } from "react-native-background-actions";

const SERVICE_OPTIONS: BackgroundTaskOptions = {
  taskName: "exarchConnection",
  taskTitle: "Connected to your hives",
  taskDesc: "Exarch keeps listening so chats can reach you",
  taskIcon: { name: "notification_icon", type: "drawable" },
  color: "#8a8a8a",
  foregroundServiceType: ["remoteMessaging"],
};

function stayConnected(): Promise<void> {
  return new Promise(() => undefined);
}

export function isKeptConnected(): boolean {
  return BackgroundService.isRunning();
}

export async function keepConnected(): Promise<void> {
  if (Platform.OS !== "android" || isKeptConnected() || AppState.currentState !== "active") return;
  await BackgroundService.start(stayConnected, SERVICE_OPTIONS).catch(() => undefined);
}

export async function stopKeepingConnected(): Promise<void> {
  if (!isKeptConnected()) return;
  await BackgroundService.stop();
}
