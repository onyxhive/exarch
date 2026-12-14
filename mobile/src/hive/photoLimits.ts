import type { ImageAttachment } from "@desktop/types";
import { byteSizeOf, MAX_IMAGES } from "../../../src/imageAttachments.ts";

export const MAX_PHOTO_SIDE = 2000;
export const PHOTO_QUALITY = 0.8;
export const PHOTO_MEDIA_TYPE = "image/jpeg";
export const MAX_PHOTO_UPLOAD_BYTES = 10 * 1024 * 1024;

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const TOO_MANY_PHOTOS = `You can attach up to ${MAX_IMAGES} photos`;
const TOO_LARGE_IN_TOTAL = "Photos in one message can add up to 10 MB";
const TOO_LARGE_ALONE = "A photo is still over 5 MB after shrinking";

export interface PhotoSize {
  width: number;
  height: number;
}

export type ResizeTarget = { width: number } | { height: number };

export interface PhotoAdmission {
  admitted: ImageAttachment[];
  problem: string | null;
}

export function downscaleTarget({ width, height }: PhotoSize): ResizeTarget | null {
  if (Math.max(width, height) <= MAX_PHOTO_SIDE) return null;
  return width >= height ? { width: MAX_PHOTO_SIDE } : { height: MAX_PHOTO_SIDE };
}

export function photosLeft(current: readonly ImageAttachment[]): number {
  return Math.max(0, MAX_IMAGES - current.length);
}

function totalBytes(images: readonly ImageAttachment[]): number {
  return images.reduce((sum, image) => sum + byteSizeOf(image), 0);
}

export function admitPhotos(
  current: readonly ImageAttachment[],
  candidates: readonly ImageAttachment[],
): PhotoAdmission {
  let total = totalBytes(current);
  const admitted: ImageAttachment[] = [];
  for (const candidate of candidates) {
    const size = byteSizeOf(candidate);
    if (size > MAX_PHOTO_BYTES) return { admitted, problem: TOO_LARGE_ALONE };
    if (current.length + admitted.length >= MAX_IMAGES) return { admitted, problem: TOO_MANY_PHOTOS };
    if (total + size > MAX_PHOTO_UPLOAD_BYTES) return { admitted, problem: TOO_LARGE_IN_TOTAL };
    total += size;
    admitted.push(candidate);
  }
  return { admitted, problem: null };
}
