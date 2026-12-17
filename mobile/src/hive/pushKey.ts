import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { base64Of } from "./sealedAlert";

const PUSH_KEY = "pushKey";
const KEY_BYTES = 32;

let ensuredKey: Promise<string> | null = null;

export function storedPushKey(): Promise<string | null> {
  return SecureStore.getItemAsync(PUSH_KEY);
}

async function storedOrNewPushKey(): Promise<string> {
  const stored = await storedPushKey();
  if (stored) return stored;
  const key = base64Of(getRandomBytes(KEY_BYTES));
  await SecureStore.setItemAsync(PUSH_KEY, key);
  return key;
}

export function ensuredPushKey(): Promise<string> {
  ensuredKey ??= storedOrNewPushKey().catch((failure: unknown) => {
    ensuredKey = null;
    throw failure;
  });
  return ensuredKey;
}
