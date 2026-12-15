import { use, useEffect, useState } from "react";
import { AwakeContext } from "@/hive/AwakeContext";

const MINUTE_MS = 60_000;

export function useNow(intervalMs = MINUTE_MS): number {
  const isAwake = use(AwakeContext);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!isAwake) return;
    setNow((shown) => (Date.now() - shown < intervalMs ? shown : Date.now()));
    const ticking = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(ticking);
  }, [intervalMs, isAwake]);

  return now;
}
