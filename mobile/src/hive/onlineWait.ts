import type { HiveClient } from "./client.ts";

export type StatusSource = Pick<HiveClient, "currentStatus" | "onStatusChange">;

export function whenOnline(client: StatusSource, timeoutMs: number): Promise<boolean> {
  if (client.currentStatus() === "online") return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (isOnline: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(isOnline);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const unsubscribe = client.onStatusChange(() => client.currentStatus() === "online" && finish(true));
  });
}
