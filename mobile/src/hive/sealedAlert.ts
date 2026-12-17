import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";

export type AlertKind = "approval" | "question" | "finished" | "failed";

export interface PushedApproval {
  readonly requestId: string;
  readonly offersApprove: boolean;
}

export interface PushedAlert {
  readonly hiveId: string;
  readonly chatId: string;
  readonly kind: AlertKind;
  readonly title: string;
  readonly body: string;
  readonly approval: PushedApproval | null;
}

const SEALED_VERSION = 1;
const ALERT_KINDS: readonly string[] = ["approval", "question", "finished", "failed"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isAlertKind(value: unknown): value is AlertKind {
  return typeof value === "string" && ALERT_KINDS.includes(value);
}

export function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export function base64Of(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

export function parsedRecord(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function sealedFrom(data: unknown): Record<string, unknown> | null {
  if (!isRecord(data)) return null;
  return typeof data.dataString === "string" ? parsedRecord(data.dataString) : data;
}

function approvalOf(value: unknown): PushedApproval | null {
  if (!isRecord(value) || !isText(value.requestId)) return null;
  return { requestId: value.requestId, offersApprove: value.offersApprove === true };
}

export function pushedAlertOf(value: unknown): PushedAlert | null {
  if (!isRecord(value)) return null;
  const { hiveId, chatId, kind, title, body } = value;
  if (!isText(hiveId) || !isText(chatId) || !isAlertKind(kind)) return null;
  if (typeof title !== "string" || typeof body !== "string") return null;
  const approval = kind === "approval" ? approvalOf(value.approval) : null;
  return { hiveId, chatId, kind, title, body, approval };
}

export function openSealedAlert(keyBase64: string, data: unknown): PushedAlert | null {
  const sealed = sealedFrom(data);
  if (!sealed || Number(sealed.v) !== SEALED_VERSION) return null;
  if (typeof sealed.n !== "string" || typeof sealed.c !== "string") return null;
  try {
    const cipher = xchacha20poly1305(bytesOf(keyBase64), bytesOf(sealed.n));
    const plaintext = cipher.decrypt(bytesOf(sealed.c));
    return pushedAlertOf(parsedRecord(new TextDecoder().decode(plaintext)));
  } catch {
    return null;
  }
}
