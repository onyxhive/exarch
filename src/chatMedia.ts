export type MediaKind = "image" | "video" | "html";

export interface MediaPiece {
  mediaType: string;
  size: number;
  modified: number | null;
  dataBase64: string;
}

const KINDS_BY_EXTENSION: ReadonlyMap<string, MediaKind> = new Map([
  ["png", "image"],
  ["jpg", "image"],
  ["jpeg", "image"],
  ["gif", "image"],
  ["webp", "image"],
  ["svg", "image"],
  ["mp4", "video"],
  ["m4v", "video"],
  ["mov", "video"],
  ["webm", "video"],
  ["html", "html"],
  ["htm", "html"],
]);
const EXTENSION = /[^/]\.([a-z0-9]+)$/i;
const PERCENT_ENCODED_RUN = /(?:%[0-9a-f]{2})+/gi;
const UPDATE_NEEDED = "Update Exarch on this machine to see this";
export const UNSUPPORTED_FILE_TEXT = "This file can't be shown";
const LOAD_FAILED = "Couldn't load this file";
const FAILURE_TEXTS: readonly (readonly [prefix: string, text: string])[] = [
  ["media-missing:", "This file is gone"],
  ["media-too-big:", "This file is too big to show"],
  ["media-unsupported:", UNSUPPORTED_FILE_TEXT],
  ["media-not-shown:", UNSUPPORTED_FILE_TEXT],
  ["not allowed remotely", UPDATE_NEEDED],
  ["unknown command", UPDATE_NEEDED],
];

function decodedRun(run: string): string {
  try {
    return decodeURIComponent(run);
  } catch {
    return run;
  }
}

export function mediaPathOf(src: string): string | null {
  if (!src.startsWith("/") || src.startsWith("//")) return null;
  return src.replace(PERCENT_ENCODED_RUN, decodedRun);
}

export function mediaKindOf(path: string): MediaKind | null {
  const extension = EXTENSION.exec(path)?.[1].toLowerCase();
  return (extension && KINDS_BY_EXTENSION.get(extension)) || null;
}

function byteCountOf(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : Number(base64.endsWith("="));
  return (base64.length * 3) / 4 - padding;
}

export async function forEachMediaPiece(
  load: (offset: number) => Promise<MediaPiece>,
  take: (piece: MediaPiece, offset: number) => void | Promise<void>,
): Promise<void> {
  const first = await load(0);
  let piece = first;
  let offset = 0;
  for (;;) {
    if (piece.size !== first.size || piece.modified !== first.modified) {
      throw new Error("The file changed while it was loading");
    }
    const end = offset + byteCountOf(piece.dataBase64);
    if (end === offset && end < first.size) throw new Error("The file ended early");
    await take(piece, offset);
    if (end >= first.size) return;
    offset = end;
    piece = await load(offset);
  }
}

export function mediaFailureText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return FAILURE_TEXTS.find(([prefix]) => message.startsWith(prefix))?.[1] ?? LOAD_FAILED;
}
