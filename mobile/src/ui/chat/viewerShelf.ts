import { router } from "expo-router";

export interface ShelvedCode {
  readonly language: string;
  readonly source: string;
}

export interface ShelvedFile {
  readonly uri: string;
  readonly label: string;
}

let code: ShelvedCode | null = null;
let photo: ShelvedFile | null = null;
let video: ShelvedFile | null = null;
let page: ShelvedFile | null = null;
let message: string | null = null;

export function shelvedCode(): ShelvedCode | null {
  return code;
}

export function shelvedPhoto(): ShelvedFile | null {
  return photo;
}

export function shelvedVideo(): ShelvedFile | null {
  return video;
}

export function shelvedPage(): ShelvedFile | null {
  return page;
}

export function shelvedMessage(): string | null {
  return message;
}

export function openCode(next: ShelvedCode): void {
  code = next;
  router.push("/viewer/code");
}

export function openPhoto(next: ShelvedFile): void {
  photo = next;
  router.push("/viewer/photo");
}

export function openVideo(next: ShelvedFile): void {
  video = next;
  router.push("/viewer/video");
}

export function openPage(next: ShelvedFile): void {
  page = next;
  router.push("/viewer/page");
}

export function openMessage(text: string): void {
  message = text;
  router.push("/viewer/message");
}
