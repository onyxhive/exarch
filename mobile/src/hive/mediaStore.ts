import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { forEachMediaPiece, type MediaPiece } from "@desktop/chatMedia";
import type { HiveClient } from "./client";
import { cacheKeyOf } from "./connections";
import { withRecentlyUsed } from "./recentBudget";

const CHAT_MEDIA_COMMAND = "load_chat_media";
const MEDIA_FOLDER = "chat-media";
const MEDIA_FOLDER_LIMITS = { maxEntries: Number.POSITIVE_INFINITY, maxBytes: 200 * 1024 * 1024 };
const PAST_THE_END = Number.MAX_SAFE_INTEGER;
const downloadsInFlight = new Map<string, Promise<string>>();
const unfinishedNames = new Set<string>();

interface MediaRequest {
  readonly cacheKey: string;
  readonly chatId: string;
  readonly path: string;
  readonly load: (offset: number) => Promise<MediaPiece>;
}

interface UnfinishedMedia {
  readonly file: File;
  readonly modified: number | null;
}

function openMediaFolder(): Directory {
  const folder = new Directory(Paths.cache, MEDIA_FOLDER);
  folder.create({ intermediates: true, idempotent: true });
  return folder;
}

async function mediaFileOf(request: MediaRequest, modified: number | null): Promise<File> {
  const identity = JSON.stringify([request.cacheKey, request.chatId, request.path, modified]);
  const name = await digestStringAsync(CryptoDigestAlgorithm.SHA256, identity);
  const extension = request.path.slice(request.path.lastIndexOf(".")).toLowerCase();
  return new File(openMediaFolder(), `${name}${extension}`);
}

function removeOldMedia(newest: File): void {
  const others = openMediaFolder()
    .list()
    .filter((entry) => entry instanceof File)
    .filter((file) => file.name !== newest.name && !unfinishedNames.has(file.name))
    .map((file) => ({ file, bytes: file.size, savedAt: file.lastModified ?? 0 }))
    .sort((left, right) => right.savedAt - left.savedAt);
  const used = { file: newest, bytes: newest.size, savedAt: newest.lastModified ?? 0 };
  const { evicted } = withRecentlyUsed(others, used, ({ file }) => file.name, MEDIA_FOLDER_LIMITS);
  evicted.forEach(({ file }) => file.delete());
}

async function downloadInto(file: File, request: MediaRequest): Promise<UnfinishedMedia> {
  let modified: number | null = null;
  await forEachMediaPiece(request.load, async (piece) => {
    modified = piece.modified;
    await file.write(piece.dataBase64, { encoding: "base64", append: true });
  });
  return { file, modified };
}

async function finish(request: MediaRequest, unfinished: UnfinishedMedia): Promise<string> {
  const finished = await mediaFileOf(request, unfinished.modified);
  await unfinished.file.move(finished, { overwrite: true });
  removeOldMedia(finished);
  return finished.uri;
}

async function download(request: MediaRequest): Promise<string> {
  const file = new File(openMediaFolder(), `${randomUUID()}.part`);
  const { name } = file;
  unfinishedNames.add(name);
  try {
    return await finish(request, await downloadInto(file, request));
  } catch (failure) {
    if (file.exists) file.delete();
    throw failure;
  } finally {
    unfinishedNames.delete(name);
  }
}

async function savedOrDownloaded(request: MediaRequest): Promise<string> {
  const { modified } = await request.load(PAST_THE_END);
  const saved = await mediaFileOf(request, modified);
  return saved.exists ? saved.uri : download(request);
}

export function loadChatMediaFile(client: HiveClient, chatId: string, path: string): Promise<string> {
  const cacheKey = cacheKeyOf(client);
  const downloadKey = JSON.stringify([cacheKey, chatId, path]);
  const pending = downloadsInFlight.get(downloadKey);
  if (pending) return pending;
  const load = (offset: number) => client.call<MediaPiece>(CHAT_MEDIA_COMMAND, { chatId, path, offset });
  const loading = savedOrDownloaded({ cacheKey, chatId, path, load }).finally(() =>
    downloadsInFlight.delete(downloadKey),
  );
  downloadsInFlight.set(downloadKey, loading);
  return loading;
}
