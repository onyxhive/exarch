import type { NotificationRequestInput } from "expo-notifications";
import type { PermissionDecision } from "@desktop/types";
import { parsedRecord, type PushedAlert, type PushedApproval } from "./sealedAlert.ts";

export interface AlertPlace {
  readonly hiveId: string;
  readonly chatId: string;
}

export interface AlertAnswer extends AlertPlace {
  readonly requestId: string;
  readonly decision: PermissionDecision;
  readonly identifier: string;
}

export const ALERTS_CHANNEL = "chatAlerts";
export const APPROVE_ACTION = "approve";
export const DENY_ACTION = "deny";
export const APPROVAL_CATEGORY = "approval";
export const DENY_ONLY_CATEGORY = "denyOnly";
const DECISIONS = new Map<unknown, PermissionDecision>([
  [APPROVE_ACTION, "once"],
  [DENY_ACTION, "deny"],
]);
const UNSENT_TITLE = "Couldn't send your answer";
const UNSENT_BODY = "Open the chat to answer there";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function alertIdentifier({ hiveId, chatId }: AlertPlace): string {
  return `${hiveId}.${chatId}`;
}

function categoryOf(approval: PushedApproval | null): string | undefined {
  if (!approval) return undefined;
  return approval.offersApprove ? APPROVAL_CATEGORY : DENY_ONLY_CATEGORY;
}

export function alertNotice(alert: PushedAlert, hiveName: string): NotificationRequestInput {
  const { hiveId, chatId, approval } = alert;
  return {
    identifier: alertIdentifier(alert),
    content: {
      title: alert.title,
      body: alert.body,
      subtitle: hiveName,
      categoryIdentifier: categoryOf(approval),
      data: { hiveId, chatId, requestId: approval?.requestId ?? null },
    },
    trigger: { channelId: ALERTS_CHANNEL },
  };
}

export function unsentNotice(place: AlertPlace, hiveName: string): NotificationRequestInput {
  const { hiveId, chatId } = place;
  return {
    identifier: alertIdentifier(place),
    content: { title: UNSENT_TITLE, body: UNSENT_BODY, subtitle: hiveName, data: { hiveId, chatId } },
    trigger: { channelId: ALERTS_CHANNEL },
  };
}

function requestOf(response: unknown): Record<string, unknown> | null {
  if (!isRecord(response) || !isRecord(response.notification)) return null;
  const request = response.notification.request;
  return isRecord(request) ? request : null;
}

export function alertDataOf(content: unknown): Record<string, unknown> | null {
  if (!isRecord(content)) return null;
  if (isRecord(content.data)) return content.data;
  return typeof content.dataString === "string" ? parsedRecord(content.dataString) : null;
}

export function alertPlaceOf(response: unknown): AlertPlace | null {
  const data = alertDataOf(requestOf(response)?.content);
  const hiveId = textOf(data?.hiveId);
  const chatId = textOf(data?.chatId);
  return hiveId && chatId ? { hiveId, chatId } : null;
}

export function alertAnswerOf(response: unknown): AlertAnswer | null {
  const place = alertPlaceOf(response);
  const request = requestOf(response);
  const decision = isRecord(response) ? DECISIONS.get(response.actionIdentifier) : undefined;
  const requestId = textOf(alertDataOf(request?.content)?.requestId);
  const identifier = textOf(request?.identifier);
  if (!place || !decision || !requestId || !identifier) return null;
  return { ...place, requestId, decision, identifier };
}
