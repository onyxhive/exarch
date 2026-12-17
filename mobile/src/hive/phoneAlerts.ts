import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import {
  ALERTS_CHANNEL,
  APPROVAL_CATEGORY,
  APPROVE_ACTION,
  DENY_ACTION,
  DENY_ONLY_CATEGORY,
  alertAnswerOf,
  alertDataOf,
  alertNotice,
  alertPlaceOf,
  unsentNotice,
  type AlertAnswer,
  type AlertPlace,
} from "./alertNotice";
import { HiveClient } from "./client";
import { whenOnline } from "./onlineWait";
import { storedPushKey } from "./pushKey";
import { savedHives, type SavedHive } from "./savedHives";
import { openSealedAlert } from "./sealedAlert";

const ALERT_TASK = "exarch-chat-alert";
const RETIRED_CONNECTION_CHANNEL = "hiveConnection";
const ANSWER_COMMAND = "answer_permission";
const ANSWER_WAIT_MS = 10_000;
const ALERTS_CHANNEL_NAME = "Chat alerts";
const ALERTS_CHANNEL_DESCRIPTION = "A chat needs your approval, asked a question, finished or failed";
const APPROVE_BUTTON: Notifications.NotificationAction = {
  identifier: APPROVE_ACTION,
  buttonTitle: "Approve",
  options: { opensAppToForeground: false },
};
const DENY_BUTTON: Notifications.NotificationAction = {
  identifier: DENY_ACTION,
  buttonTitle: "Deny",
  options: { opensAppToForeground: false, isDestructive: true },
};
const SHOWN: Notifications.NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};
const HIDDEN: Notifications.NotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

function hiveOf(hiveId: string): SavedHive | undefined {
  return savedHives().find((hive) => hive.id === hiveId);
}

export async function prepareAlertChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(ALERTS_CHANNEL, {
    name: ALERTS_CHANNEL_NAME,
    description: ALERTS_CHANNEL_DESCRIPTION,
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.deleteNotificationChannelAsync(RETIRED_CONNECTION_CHANNEL);
}

async function prepareAnswerButtons(): Promise<void> {
  await Notifications.setNotificationCategoryAsync(APPROVAL_CATEGORY, [APPROVE_BUTTON, DENY_BUTTON]);
  await Notifications.setNotificationCategoryAsync(DENY_ONLY_CATEGORY, [DENY_BUTTON]);
}

async function showPushedAlert(pushed: unknown): Promise<void> {
  const key = await storedPushKey();
  const alert = key ? openSealedAlert(key, pushed) : null;
  const hive = alert ? hiveOf(alert.hiveId) : undefined;
  if (!alert || !hive) return;
  await prepareAnswerButtons();
  await Notifications.scheduleNotificationAsync(alertNotice(alert, hive.name));
}

async function sendAnswer(hive: SavedHive, answer: AlertAnswer): Promise<boolean> {
  const client = new HiveClient({ address: hive.address, token: hive.token });
  client.start();
  try {
    if (!(await whenOnline(client, ANSWER_WAIT_MS))) return false;
    const { chatId, requestId, decision } = answer;
    await client.call(ANSWER_COMMAND, { chatId, requestId, decision });
    return true;
  } catch {
    return false;
  } finally {
    client.stop();
  }
}

async function answerFromAlert(answer: AlertAnswer): Promise<void> {
  const hive = hiveOf(answer.hiveId);
  if (!hive) return;
  if (await sendAnswer(hive, answer)) await Notifications.dismissNotificationAsync(answer.identifier);
  else await Notifications.scheduleNotificationAsync(unsentNotice(answer, hive.name));
}

async function isAlertStillShown(answer: AlertAnswer): Promise<boolean> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  return shown.some(
    ({ request }) =>
      request.identifier === answer.identifier && alertDataOf(request.content)?.requestId === answer.requestId,
  );
}

export async function respondToAlert(
  response: Notifications.NotificationResponse,
  openChat: (place: AlertPlace) => void,
): Promise<void> {
  if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    const place = alertPlaceOf(response);
    if (place) openChat(place);
    return;
  }
  const answer = alertAnswerOf(response);
  if (!answer || AppState.currentState !== "active") return;
  if (await isAlertStillShown(answer)) await answerFromAlert(answer);
}

function isPushed(notification: Notifications.Notification): boolean {
  const trigger = notification.request.trigger as { type?: unknown } | null;
  return trigger?.type === "push";
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(ALERT_TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (!("actionIdentifier" in data)) return showPushedAlert(data.data);
  const answer = alertAnswerOf(data);
  if (answer) await answerFromAlert(answer);
});

Notifications.setNotificationHandler({
  handleNotification: async (notification) => (isPushed(notification) ? HIDDEN : SHOWN),
});

Notifications.registerTaskAsync(ALERT_TASK).catch(() => undefined);
