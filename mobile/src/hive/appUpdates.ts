import { useEffect } from "react";
import { AppState } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { isUpdateCheckDue } from "./appUpdateTiming";

let lastCheckedAt = Date.now();

async function downloadUpdate(): Promise<void> {
  const { isAvailable } = await Updates.checkForUpdateAsync();
  if (isAvailable) await Updates.fetchUpdateAsync();
}

function checkWhenDue(): void {
  if (!Updates.isEnabled || !isUpdateCheckDue(lastCheckedAt, Date.now())) return;
  lastCheckedAt = Date.now();
  downloadUpdate().catch(() => undefined);
}

export function useQuietAppUpdates(): void {
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => state === "active" && checkWhenDue());
    return () => subscription.remove();
  }, []);
}

export function appVersionLabel(): string {
  const version = `Exarch for this phone ${Constants.expoConfig?.version ?? ""}`.trim();
  const updatedAt = Updates.createdAt?.toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return updatedAt ? `${version}, from ${updatedAt}.` : `${version}.`;
}
