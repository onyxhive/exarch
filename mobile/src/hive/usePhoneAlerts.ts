import { useEffect } from "react";
import { router } from "expo-router";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import type { AlertPlace } from "./alertNotice";
import { clientFor } from "./connections";
import { prepareAlertChannel, respondToAlert } from "./phoneAlerts";
import { ensuredPushKey } from "./pushKey";
import { registerWhileOnline, type PushRegistration } from "./pushRegistration";
import { useSavedHives } from "./savedHives";

async function pushRegistration(): Promise<PushRegistration | null> {
  await prepareAlertChannel();
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  return { token, key: await ensuredPushKey() };
}

function openChat({ hiveId, chatId }: AlertPlace): void {
  router.push({ pathname: "/open", params: { hive: hiveId, chat: chatId } });
}

export function usePhoneAlerts(): void {
  const hives = useSavedHives();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (hives.length === 0) return;
    let isCurrent = true;
    let stops: (() => void)[] = [];
    pushRegistration().then(
      (registration) => {
        if (!registration || !isCurrent) return;
        stops = hives.map((hive) => registerWhileOnline(clientFor(hive), hive.id, registration));
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
      stops.forEach((stop) => stop());
    };
  }, [hives]);

  useEffect(() => {
    if (!response) return;
    Notifications.clearLastNotificationResponse();
    respondToAlert(response, openChat).catch(() => undefined);
  }, [response]);
}
