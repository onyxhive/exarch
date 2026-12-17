import type { PermissionDecision } from "@desktop/types";

export type AlertKind = "approval" | "question" | "finished" | "failed";

export interface AlertApproval {
  readonly requestId: string;
  readonly offersApprove: boolean;
}

export interface PhoneAlert {
  readonly chatId: string;
  readonly kind: AlertKind;
  readonly title: string;
  readonly body: string;
  readonly approval: AlertApproval | null;
}

export interface AlertPlace {
  readonly hiveId: string;
  readonly chatId: string;
}

export interface AlertAnswer extends AlertPlace {
  readonly requestId: string;
  readonly decision: PermissionDecision;
}

export const PHONE_ALERT_EVENT = "phone-alert";
export const APPROVE_ACTION = "approve";
export const DENY_ACTION = "deny";
export const APPROVAL_CATEGORY = "approval";
export const DENY_ONLY_CATEGORY = "denyonly";

const ALERT_KINDS: readonly string[] = ["approval", "question", "finished", "failed"];
const DECISIONS_BY_ACTION: Readonly<Record<string, PermissionDecision>> = {
  [APPROVE_ACTION]: "once",
  [DENY_ACTION]: "deny",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function approvalOf(value: unknown): AlertApproval | null | undefined {
  if (value === null || value === undefined) return null;
  if (!isRecord(value) || !isText(value.requestId) || typeof value.offersApprove !== "boolean") return undefined;
  return { requestId: value.requestId, offersApprove: value.offersApprove };
}

export function phoneAlertOf(payload: unknown): PhoneAlert | null {
  if (!isRecord(payload)) return null;
  const { chatId, kind, title, body } = payload;
  if (!isText(chatId) || typeof kind !== "string" || !ALERT_KINDS.includes(kind)) return null;
  if (typeof title !== "string" || typeof body !== "string") return null;
  const approval = approvalOf(payload.approval);
  if (approval === undefined) return null;
  return { chatId, kind: kind as AlertKind, title, body, approval: kind === "approval" ? approval : null };
}

export function alertNotificationId(place: AlertPlace): string {
  return `${place.hiveId}.${place.chatId}`;
}

export function alertCategoryOf(alert: PhoneAlert): string | undefined {
  if (!alert.approval) return undefined;
  return alert.approval.offersApprove ? APPROVAL_CATEGORY : DENY_ONLY_CATEGORY;
}

export function alertDataOf(hiveId: string, alert: PhoneAlert): Record<string, string> {
  const place = { hiveId, chatId: alert.chatId };
  return alert.approval ? { ...place, requestId: alert.approval.requestId } : place;
}

export function alertPlaceOf(data: unknown): AlertPlace | null {
  if (!isRecord(data) || !isText(data.hiveId) || !isText(data.chatId)) return null;
  return { hiveId: data.hiveId, chatId: data.chatId };
}

export function alertAnswerOf(actionIdentifier: string, data: unknown): AlertAnswer | null {
  const decision = DECISIONS_BY_ACTION[actionIdentifier];
  const place = alertPlaceOf(data);
  if (!decision || !place || !isRecord(data) || !isText(data.requestId)) return null;
  return { ...place, requestId: data.requestId, decision };
}
