import type { HiveClient } from "./client.ts";

export interface PushRegistration {
  readonly token: string;
  readonly key: string;
}

export type RegisteringClient = Pick<HiveClient, "currentStatus" | "onStatusChange" | "call">;

export const REGISTER_PUSH = "register_push";

export function registerWhileOnline(
  client: RegisteringClient,
  hiveId: string,
  registration: PushRegistration,
): () => void {
  const registerWhenOnline = () => {
    if (client.currentStatus() !== "online") return;
    client.call(REGISTER_PUSH, { ...registration, hiveId }).catch(() => undefined);
  };
  registerWhenOnline();
  return client.onStatusChange(registerWhenOnline);
}
