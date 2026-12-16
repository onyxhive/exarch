import { useEffect, useState } from "react";
import { openConnection, type HiveConnection } from "./connections";
import { useSavedHives, type SavedHive } from "./savedHives";

const GRACE_MS = 2500;

function watchOffline({ client }: HiveConnection, onChange: (isOffline: boolean) => void): () => void {
  let waiting: ReturnType<typeof setTimeout> | null = null;

  function stopWaiting() {
    if (waiting) clearTimeout(waiting);
    waiting = null;
  }

  function check() {
    if (client.currentStatus() === "online") {
      stopWaiting();
      onChange(false);
      return;
    }
    waiting ??= setTimeout(() => onChange(true), GRACE_MS);
  }

  const stopStatus = client.onStatusChange(check);
  check();
  return () => {
    stopWaiting();
    stopStatus();
  };
}

function withMembership(ids: ReadonlySet<string>, id: string, isMember: boolean): ReadonlySet<string> {
  if (ids.has(id) === isMember) return ids;
  return new Set(isMember ? [...ids, id] : [...ids].filter((other) => other !== id));
}

export function useOfflineMachines(): readonly SavedHive[] {
  const hives = useSavedHives();
  const [offlineIds, setOfflineIds] = useState<ReadonlySet<string>>(
    () => new Set(hives.filter((hive) => openConnection(hive).client.currentStatus() === "offline").map(({ id }) => id)),
  );

  useEffect(() => {
    const stops = hives.map((hive) =>
      watchOffline(openConnection(hive), (isOffline) =>
        setOfflineIds((current) => withMembership(current, hive.id, isOffline)),
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [hives]);

  return hives.filter(({ id }) => offlineIds.has(id));
}
