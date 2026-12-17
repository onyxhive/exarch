import type { HiveClient } from "./client.ts";

export interface PushRegistration {
  readonly token: string;
  readonly key: string;
}

export type RegisteringClient = Pick<HiveClient, "currentStatus" | "onStatusChange" | "call">;

export const REGISTER_PUSH = "register_push";
export const UNREGISTER_PUSH = "unregister_push";
const UNREGISTER_WAIT_MS = 3000;

let registeredToken: string | null = null;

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

export function rememberRegisteredToken(token: string): void {
  registeredToken = token;
}

export async function unregisterPush(
  client: RegisteringClient | undefined,
  waitMs: number = UNREGISTER_WAIT_MS,
): Promise<void> {
  if (!client || !registeredToken || client.currentStatus() !== "online") return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  const unregistered = client.call(UNREGISTER_PUSH, { token: registeredToken }).then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([unregistered, waited]);
  clearTimeout(timer);
}
