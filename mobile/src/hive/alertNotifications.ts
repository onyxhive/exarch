import * as Notifications from "expo-notifications";
import type { HiveClient } from "./client";
import { clientFor, openConnection } from "./connections";
import { whenOnline } from "./onlineWait";
import {
  alertAnswerOf,
  alertCategoryOf,
  alertDataOf,
  alertNotificationId,
  APPROVAL_CATEGORY,
  APPROVE_ACTION,
  DENY_ACTION,
  DENY_ONLY_CATEGORY,
  PHONE_ALERT_EVENT,
  phoneAlertOf,
  type AlertAnswer,
} from "./phoneAlerts";
import { onSavedHivesChange, savedHives, type SavedHive } from "./savedHives";

interface HiveAlertListener {
  client: HiveClient;
  stop: () => void;
}

const ALERT_CHANNEL = "chatAlerts";
const ANSWER_PERMISSION = "answer_permission";
const ANSWER_WAIT_MS = 10_000;
const ANSWERS_IN_BACKGROUND = { opensAppToForeground: false };
const APPROVE_BUTTON = { identifier: APPROVE_ACTION, buttonTitle: "Approve", options: ANSWERS_IN_BACKGROUND };
const DENY_BUTTON = {
  identifier: DENY_ACTION,
  buttonTitle: "Deny",
  options: { ...ANSWERS_IN_BACKGROUND, isDestructive: true },
};
const SHOWN_WHILE_OPEN: Notifications.NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};

const listeners = new Map<string, HiveAlertListener>();
let preparing: Promise<unknown> | null = null;

async function prepareAlerts(): Promise<void> {
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
    name: "Chat alerts",
    description: "A chat needs your approval, asked a question, finished or failed",
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationCategoryAsync(APPROVAL_CATEGORY, [APPROVE_BUTTON, DENY_BUTTON]);
  await Notifications.setNotificationCategoryAsync(DENY_ONLY_CATEGORY, [DENY_BUTTON]);
}

async function postAlert(hive: SavedHive, client: HiveClient, payload: unknown): Promise<void> {
  const alert = phoneAlertOf(payload);
  if (!alert || client.shownChatId() === alert.chatId) return;
  await preparing;
  await Notifications.scheduleNotificationAsync({
    identifier: alertNotificationId({ hiveId: hive.id, chatId: alert.chatId }),
    content: {
      title: alert.title,
      body: alert.body,
      subtitle: hive.name,
      data: alertDataOf(hive.id, alert),
      categoryIdentifier: alertCategoryOf(alert),
    },
    trigger: { channelId: ALERT_CHANNEL },
  });
}

function listenForAlerts(hive: SavedHive): void {
  const { client } = openConnection(hive);
  const current = listeners.get(hive.id);
  if (current?.client === client) return;
  current?.stop();
  const stop = client.on(PHONE_ALERT_EVENT, (payload) => {
    postAlert(hive, client, payload).catch(() => undefined);
  });
  listeners.set(hive.id, { client, stop });
}

function followSavedHives(): void {
  const hives = savedHives();
  const savedIds = new Set(hives.map(({ id }) => id));
  listeners.forEach((listener, hiveId) => {
    if (savedIds.has(hiveId)) return;
    listener.stop();
    listeners.delete(hiveId);
  });
  hives.forEach(listenForAlerts);
}

async function sendAnswer(answer: AlertAnswer, notificationId: string): Promise<void> {
  const hive = savedHives().find(({ id }) => id === answer.hiveId);
  if (!hive) return;
  const client = clientFor(hive);
  if (!(await whenOnline(client, ANSWER_WAIT_MS))) return;
  const { chatId, requestId, decision } = answer;
  await client.call(ANSWER_PERMISSION, { chatId, requestId, decision });
  await Notifications.dismissNotificationAsync(notificationId);
}

function answerFromAlert(response: Notifications.NotificationResponse): void {
  const { identifier, content } = response.notification.request;
  const answer = alertAnswerOf(response.actionIdentifier, content.data);
  if (answer) sendAnswer(answer, identifier).catch(() => undefined);
}

export function watchPhoneAlerts(): void {
  if (preparing) return;
  preparing = prepareAlerts().catch(() => undefined);
  Notifications.setNotificationHandler({ handleNotification: async () => SHOWN_WHILE_OPEN });
  Notifications.addNotificationResponseReceivedListener(answerFromAlert);
  onSavedHivesChange(followSavedHives);
  followSavedHives();
}

export async function mayPostAlerts(): Promise<boolean> {
  await preparing;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}
