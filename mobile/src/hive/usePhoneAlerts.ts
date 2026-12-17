import { useEffect } from "react";
import { router } from "expo-router";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import * as Notifications from "expo-notifications";
import type { AlertPlace } from "./alertNotice";
import { clientFor } from "./connections";
import { prepareAlertChannel, respondToAlert } from "./phoneAlerts";
import { ensuredPushKey } from "./pushKey";
import { registerWhileOnline, rememberRegisteredToken, type PushRegistration } from "./pushRegistration";
import { useSavedHives } from "./savedHives";

const RETIRED_HIVE_LIST = "../shared_prefs/exarch_alert_hives.xml";

function forgetRetiredHiveList(): void {
  const retired = new File(Paths.document, RETIRED_HIVE_LIST);
  if (retired.exists) retired.delete();
}

async function pushRegistration(): Promise<PushRegistration | null> {
  await prepareAlertChannel();
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  rememberRegisteredToken(token);
  return { token, key: await ensuredPushKey() };
}

function openChat({ hiveId, chatId }: AlertPlace): void {
  router.push({ pathname: "/open", params: { hive: hiveId, chat: chatId } });
}

export function usePhoneAlerts(): void {
  const hives = useSavedHives();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    Promise.resolve().then(forgetRetiredHiveList).catch(() => undefined);
  }, []);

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
