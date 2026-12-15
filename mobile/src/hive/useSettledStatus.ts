import { useEffect, useState } from "react";
import type { HiveClient, HiveStatus } from "./client";
import { useHiveStatus } from "./connections";

const GRACE_MS = 2500;
const lostClients = new WeakSet<HiveClient>();

function isReaching(status: HiveStatus): boolean {
  return status === "connecting" || status === "offline";
}

export function useSettledStatus(client: HiveClient): HiveStatus {
  const status = useHiveStatus(client);
  const [isGraceOver, setIsGraceOver] = useState(() => lostClients.has(client));
  const [lastSettled, setLastSettled] = useState<HiveStatus>("connecting");
  const isWaiting = isReaching(status);

  if (!isWaiting && status !== lastSettled) setLastSettled(status);

  useEffect(() => {
    if (!isWaiting) {
      lostClients.delete(client);
      setIsGraceOver(false);
      return;
    }
    const waiting = setTimeout(() => {
      lostClients.add(client);
      setIsGraceOver(true);
    }, GRACE_MS);
    return () => clearTimeout(waiting);
  }, [client, isWaiting]);

  if (!isWaiting) return status;
  return isGraceOver ? "offline" : lastSettled;
}
