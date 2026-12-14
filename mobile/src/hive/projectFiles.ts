export type { DirEntry, FileContent } from "@desktop/workbenchApi";

const SECRET_REFUSAL = "secret-file";
const BYTE_UNITS = ["B", "KB", "MB", "GB"];
const BYTES_PER_UNIT = 1024;

export function chatTarget(chatId: string): { chat: string } {
  return { chat: chatId };
}

export function childPath(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

export function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

export function isSecretRefusal(error: string | null): boolean {
  return error?.includes(SECRET_REFUSAL) ?? false;
}

export function byteSizeLabel(bytes: number): string {
  let size = bytes;
  let unit = 0;
  while (size >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    size /= BYTES_PER_UNIT;
    unit += 1;
  }
  const rounded = unit === 0 || size >= 10 ? Math.round(size) : Math.round(size * 10) / 10;
  return `${rounded} ${BYTE_UNITS[unit]}`;
}

export function numberedLines(text: string): { number: number; text: string }[] {
  return text.replace(/\n$/, "").split("\n").map((line, at) => ({ number: at + 1, text: line }));
}
