import { useEffect, useState } from "react";
import type { ImageAttachment } from "@desktop/types";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveStatus } from "./connections";
import { forgetCached, readCached, writeCached } from "./deviceCache";
import {
  CHAT_IMAGE_COMMAND,
  imageKey,
  isCachedImageList,
  isImageAttachment,
  withImageUsed,
  type CachedImage,
  type ImageRef,
} from "./chatImages";

const recentByHive = new Map<string, CachedImage[]>();
const loadsInFlight = new Map<string, Promise<ImageAttachment>>();

function recentKey(cacheKey: string): string {
  return `${cacheKey}:images`;
}

function storedKey(cacheKey: string, key: string): string {
  return `${cacheKey}:image:${key}`;
}

function recentOf(cacheKey: string): CachedImage[] {
  return recentByHive.get(cacheKey) ?? readCached(recentKey(cacheKey), isCachedImageList) ?? [];
}

function rememberImage(cacheKey: string, key: string, image: ImageAttachment): void {
  const serialized = JSON.stringify(image);
  const { kept, evicted } = withImageUsed(recentOf(cacheKey), { key, bytes: serialized.length });
  recentByHive.set(cacheKey, kept);
  writeCached(storedKey(cacheKey, key), serialized);
  writeCached(recentKey(cacheKey), JSON.stringify(kept));
  evicted.forEach((stale) => forgetCached(storedKey(cacheKey, stale.key)));
}

function loadImage(client: HiveClient, chatId: string, ref: ImageRef): Promise<ImageAttachment> {
  const cacheKey = cacheKeyOf(client);
  const key = imageKey(chatId, ref);
  const loadKey = storedKey(cacheKey, key);
  const pending = loadsInFlight.get(loadKey);
  if (pending) return pending;
  const load = client
    .call<ImageAttachment>(CHAT_IMAGE_COMMAND, { chatId, lineId: ref.lineId, index: ref.index })
    .then((image) => {
      rememberImage(cacheKey, key, image);
      return image;
    })
    .finally(() => loadsInFlight.delete(loadKey));
  loadsInFlight.set(loadKey, load);
  return load;
}

export function useChatImage(client: HiveClient, chatId: string, ref: ImageRef): ImageAttachment | null {
  const status = useHiveStatus(client);
  const [image, setImage] = useState(() =>
    readCached(storedKey(cacheKeyOf(client), imageKey(chatId, ref)), isImageAttachment),
  );
  const { lineId, index } = ref;

  useEffect(() => {
    if (image || status !== "online") return;
    let isCurrent = true;
    loadImage(client, chatId, { lineId, index }).then(
      (loaded) => isCurrent && setImage(loaded),
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, lineId, index, status, image]);

  return image;
}
