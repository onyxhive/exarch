import type { SavedHive } from "./savedHives.ts";

export function alertHivesOf(hives: readonly SavedHive[]): string {
  return JSON.stringify(hives.map(({ id, name, address, token }) => ({ id, name, address, token })));
}
