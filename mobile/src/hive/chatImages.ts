import type { ImageAttachment } from "@desktop/types";
import { withRecentlyUsed, type RecentEntries, type RecentLimits } from "./recentBudget.ts";

export const CHAT_IMAGE_COMMAND = "load_chat_image";
export const WORKSPACE_LOGO_COMMAND = "load_workspace_logo";
export const IMAGE_CACHE_LIMITS: RecentLimits = { maxEntries: 200, maxBytes: 24 * 1024 * 1024 };

export interface ImageRef {
  readonly lineId: string;
  readonly index: number;
}

export interface ReferencedImage {
  readonly mediaType: string;
  readonly imageRef: ImageRef;
}

export interface DigestedLogo {
  readonly mediaType: string;
  readonly logoDigest: string;
}

export interface CachedImage {
  readonly key: string;
  readonly bytes: number;
}

export type FeedImage = ImageAttachment | ReferencedImage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isReferencedImage(image: unknown): image is ReferencedImage {
  if (!isRecord(image) || !isRecord(image.imageRef)) return false;
  return typeof image.imageRef.lineId === "string" && typeof image.imageRef.index === "number";
}

export function isDigestedLogo(logo: unknown): logo is DigestedLogo {
  return isRecord(logo) && typeof logo.logoDigest === "string";
}

export function isImageAttachment(value: unknown): value is ImageAttachment {
  return isRecord(value) && typeof value.mediaType === "string" && typeof value.dataBase64 === "string";
}

export function wholeImages(
  images: readonly unknown[],
  load: (ref: ImageRef) => Promise<ImageAttachment>,
): Promise<ImageAttachment[]> {
  return Promise.all(
    images.map(async (image) => {
      if (isReferencedImage(image)) return load(image.imageRef);
      if (isImageAttachment(image)) return image;
      throw new Error("This photo can't be read");
    }),
  );
}

export function isCachedImageList(value: unknown): value is CachedImage[] {
  if (!Array.isArray(value)) return false;
  return value.every((entry) => isRecord(entry) && typeof entry.key === "string" && typeof entry.bytes === "number");
}

export function imageKey(chatId: string, ref: ImageRef): string {
  return `${chatId}:${ref.lineId}:${ref.index}`;
}

export function logoKey(digest: string): string {
  return `logo:${digest}`;
}

export function withImageUsed(recent: readonly CachedImage[], used: CachedImage): RecentEntries<CachedImage> {
  return withRecentlyUsed(recent, used, (image) => image.key, IMAGE_CACHE_LIMITS);
}
