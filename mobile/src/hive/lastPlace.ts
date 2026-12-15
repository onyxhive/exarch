export interface Place {
  readonly hiveId: string;
  readonly workspaceId: string | null;
}

export function isPlace(value: unknown): value is Place {
  if (typeof value !== "object" || value === null) return false;
  const { hiveId, workspaceId } = value as Record<string, unknown>;
  return typeof hiveId === "string" && (workspaceId === null || typeof workspaceId === "string");
}

export function placeToOpen(last: Place | null, hives: readonly { readonly id: string }[]): Place | null {
  if (last && hives.some((hive) => hive.id === last.hiveId)) return last;
  return hives.length > 0 ? { hiveId: hives[0].id, workspaceId: null } : null;
}
