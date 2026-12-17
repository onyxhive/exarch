import { useEffect, useRef, useState } from "react";
import type { ImageAttachment } from "@desktop/types";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveStatus } from "./connections";
import { forgetCached, forgetMemoryWithHive, readCached, writeCached } from "./deviceCache";
import { RecentMap } from "./recentMap";
import {
  CHAT_IMAGE_COMMAND,
  imageKey,
  isCachedImageList,
  isImageAttachment,
  logoKey,
  withImageUsed,
  WORKSPACE_LOGO_COMMAND,
  type CachedImage,
  type ImageRef,
} from "./chatImages";

const IMAGES_IN_MEMORY = { maxEntries: 40, maxBytes: 12 * 1024 * 1024 };
const recentByHive = new Map<string, CachedImage[]>();
const loadsInFlight = new Map<string, Promise<ImageAttachment>>();
const imagesInMemory = new RecentMap<ImageAttachment>(IMAGES_IN_MEMORY);

forgetMemoryWithHive((isForgotten) => {
  [...recentByHive.keys()].filter(isForgotten).forEach((key) => recentByHive.delete(key));
  imagesInMemory.forget(isForgotten);
});

function recentKey(cacheKey: string): string {
  return `${cacheKey}:images`;
}

function storedKey(cacheKey: string, key: string): string {
  return `${cacheKey}:image:${key}`;
}

function keepInMemory(storedImageKey: string, image: ImageAttachment): void {
  imagesInMemory.keep({ key: storedImageKey, value: image, bytes: image.dataBase64.length });
}

function storedImage(cacheKey: string, key: string): ImageAttachment | null {
  const storedImageKey = storedKey(cacheKey, key);
  const known = imagesInMemory.get(storedImageKey);
  if (known) return known;
  const saved = readCached(storedImageKey, isImageAttachment);
  if (saved) keepInMemory(storedImageKey, saved);
  return saved;
}

function recentOf(cacheKey: string): CachedImage[] {
  return recentByHive.get(cacheKey) ?? readCached(recentKey(cacheKey), isCachedImageList) ?? [];
}

function rememberImage(cacheKey: string, key: string, image: ImageAttachment): void {
  const serialized = JSON.stringify(image);
  const { kept, evicted } = withImageUsed(recentOf(cacheKey), { key, bytes: serialized.length });
  recentByHive.set(cacheKey, kept);
  keepInMemory(storedKey(cacheKey, key), image);
  writeCached(storedKey(cacheKey, key), serialized);
  writeCached(recentKey(cacheKey), JSON.stringify(kept));
  evicted.forEach((stale) => forgetCached(storedKey(cacheKey, stale.key)));
}

function loadOnce(cacheKey: string, key: string, load: () => Promise<ImageAttachment>): Promise<ImageAttachment> {
  const loadKey = storedKey(cacheKey, key);
  const pending = loadsInFlight.get(loadKey);
  if (pending) return pending;
  const loading = load()
    .then((image) => {
      rememberImage(cacheKey, key, image);
      return image;
    })
    .finally(() => loadsInFlight.delete(loadKey));
  loadsInFlight.set(loadKey, loading);
  return loading;
}

function useStoredImage(client: HiveClient, key: string, load: () => Promise<ImageAttachment>): ImageAttachment | null {
  const status = useHiveStatus(client);
  const cacheKey = cacheKeyOf(client);
  const [stored, setStored] = useState(() => ({ key, image: storedImage(cacheKey, key) }));
  const latestLoad = useRef(load);
  latestLoad.current = load;
  const image = stored.key === key ? stored.image : storedImage(cacheKey, key);

  useEffect(() => {
    if (image || status !== "online") return;
    let isCurrent = true;
    loadOnce(cacheKey, key, () => latestLoad.current()).then(
      (loaded) => isCurrent && setStored({ key, image: loaded }),
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [cacheKey, key, status, image]);

  return image;
}

function fetchChatImage(client: HiveClient, chatId: string, { lineId, index }: ImageRef): Promise<ImageAttachment> {
  return client.call<ImageAttachment>(CHAT_IMAGE_COMMAND, { chatId, lineId, index });
}

export function useChatImage(client: HiveClient, chatId: string, ref: ImageRef): ImageAttachment | null {
  return useStoredImage(client, imageKey(chatId, ref), () => fetchChatImage(client, chatId, ref));
}

export async function loadChatImage(client: HiveClient, chatId: string, ref: ImageRef): Promise<ImageAttachment> {
  const cacheKey = cacheKeyOf(client);
  const key = imageKey(chatId, ref);
  return storedImage(cacheKey, key) ?? loadOnce(cacheKey, key, () => fetchChatImage(client, chatId, ref));
}

export function useWorkspaceLogo(client: HiveClient, workspaceId: string, digest: string): ImageAttachment | null {
  return useStoredImage(client, logoKey(digest), () =>
    client.call<ImageAttachment>(WORKSPACE_LOGO_COMMAND, { workspaceId }),
  );
}
