import { useEffect, useState } from "react";
import type { HiveClient, HiveStatus } from "./client";
import { useHiveStatus } from "./connections";

const GRACE_MS = 2500;

function isReaching(status: HiveStatus): boolean {
  return status === "connecting" || status === "offline";
}

export function useSettledStatus(client: HiveClient): HiveStatus {
  const status = useHiveStatus(client);
  const [isGraceOver, setIsGraceOver] = useState(false);
  const [lastSettled, setLastSettled] = useState<HiveStatus>("connecting");
  const isWaiting = isReaching(status);

  if (!isWaiting && status !== lastSettled) setLastSettled(status);

  useEffect(() => {
    if (!isWaiting) return;
    const waiting = setTimeout(() => setIsGraceOver(true), GRACE_MS);
    return () => {
      clearTimeout(waiting);
      setIsGraceOver(false);
    };
  }, [isWaiting]);

  if (!isWaiting) return status;
  return isGraceOver ? "offline" : lastSettled;
}
