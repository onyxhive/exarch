import { useEffect, useState } from "react";
import type { HiveClient } from "./client";
import { errorMessage, useHiveStatus } from "./connections";

export interface Folder {
  name: string;
  path: string;
}

export interface FolderListing {
  path: string;
  parent: string | null;
  folders: Folder[];
}

interface LoadedListing {
  requestedPath: string | null;
  listing: FolderListing;
}

export function useFolderListing(client: HiveClient, path: string | null) {
  const status = useHiveStatus(client);
  const [loaded, setLoaded] = useState<LoadedListing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    setError(null);
    client.call<FolderListing>("list_folders", path === null ? {} : { path }).then(
      (listing) => isCurrent && setLoaded({ requestedPath: path, listing }),
      (failure) => isCurrent && setError(errorMessage(failure)),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, path, status]);

  const isLoading = error === null && loaded?.requestedPath !== path;
  return { listing: loaded?.listing ?? null, isLoading, error };
}
