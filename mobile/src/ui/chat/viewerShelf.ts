import { router } from "expo-router";

export interface ShelvedCode {
  readonly language: string;
  readonly source: string;
}

export interface ShelvedPhoto {
  readonly uri: string;
  readonly label: string;
}

let code: ShelvedCode | null = null;
let photo: ShelvedPhoto | null = null;
let message: string | null = null;

export function shelvedCode(): ShelvedCode | null {
  return code;
}

export function shelvedPhoto(): ShelvedPhoto | null {
  return photo;
}

export function shelvedMessage(): string | null {
  return message;
}

export function openCode(next: ShelvedCode): void {
  code = next;
  router.push("/viewer/code");
}

export function openPhoto(next: ShelvedPhoto): void {
  photo = next;
  router.push("/viewer/photo");
}

export function openMessage(text: string): void {
  message = text;
  router.push("/viewer/message");
}
