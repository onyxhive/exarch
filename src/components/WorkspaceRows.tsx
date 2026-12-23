import type { Editor } from "../types";

export function preferredOf(editors: Editor[], preferred: string | undefined): Editor | null {
  return editors.find((editor) => editor.id === preferred) ?? editors[0] ?? null;
}
