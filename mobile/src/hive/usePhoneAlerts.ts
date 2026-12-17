import { useEffect } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { openChatById } from "@/ui/home/links";
import { mayPostAlerts, watchPhoneAlerts } from "./alertNotifications";
import { keepConnected, stopKeepingConnected } from "./keepConnected";
import { alertPlaceOf } from "./phoneAlerts";
import { useSavedHives } from "./savedHives";

function openTappedAlert(response: Notifications.NotificationResponse | null): void {
  if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const place = alertPlaceOf(response.notification.request.content.data);
  if (!place) return;
  Notifications.clearLastNotificationResponse();
  openChatById(place.hiveId, place.chatId);
}

async function keepConnectedWhenAllowed(): Promise<void> {
  if (await mayPostAlerts()) await keepConnected();
}

function useAlertTaps(): void {
  useEffect(() => {
    openTappedAlert(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(openTappedAlert);
    return () => subscription.remove();
  }, []);
}

function useKeptConnection(hasHives: boolean): void {
  useEffect(() => {
    if (!hasHives) {
      stopKeepingConnected().catch(() => undefined);
      return;
    }
    keepConnectedWhenAllowed().catch(() => undefined);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") keepConnectedWhenAllowed().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [hasHives]);
}

export function usePhoneAlerts(): void {
  const hasHives = useSavedHives().length > 0;
  useEffect(watchPhoneAlerts, []);
  useAlertTaps();
  useKeptConnection(hasHives);
}
