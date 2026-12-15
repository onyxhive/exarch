import { useCallback, useSyncExternalStore } from "react";
import { clientFor } from "./connections";
import { savedHives, useSavedHives, type SavedHive } from "./savedHives";

function isOnline(hive: SavedHive): boolean {
  return clientFor(hive).currentStatus() === "online";
}

export function useOnlineHiveId(preferredHiveId: string): string {
  const hives = useSavedHives();

  const subscribe = useCallback(
    (listener: () => void) => {
      const unsubscribes = hives.map((hive) => clientFor(hive).onStatusChange(listener));
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    [hives],
  );

  const onlineHiveId = useCallback(() => {
    const online = savedHives().filter(isOnline);
    const isPreferredOnline = online.some((hive) => hive.id === preferredHiveId);
    return isPreferredOnline ? preferredHiveId : (online[0]?.id ?? preferredHiveId);
  }, [preferredHiveId]);

  return useSyncExternalStore(subscribe, onlineHiveId);
}
