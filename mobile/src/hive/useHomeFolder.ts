import type { HiveClient } from "./client";
import type { FolderListing } from "./folders";
import { useReading } from "./machineHooks";

export function useHomeFolder(client: HiveClient): string | null {
  return useReading<FolderListing>(client, "list_folders").data?.path ?? null;
}
