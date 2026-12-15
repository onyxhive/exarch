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

export interface OpenedWorkspace {
  readonly workspaceId: string | null;
  readonly listWhenOpened: readonly { readonly id: string }[] | null;
}

export function workspaceToShow(
  opened: OpenedWorkspace,
  workspaces: readonly { readonly id: string }[] | null,
): string | null {
  const isListed = workspaces?.some((workspace) => workspace.id === opened.workspaceId) ?? false;
  const canBeUnlisted = workspaces === opened.listWhenOpened || workspaces === null;
  if (opened.workspaceId !== null && (isListed || canBeUnlisted)) return opened.workspaceId;
  return workspaces?.[0]?.id ?? null;
}
