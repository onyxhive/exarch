import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { PRESETS_UPDATED, type SessionPreset } from "./presets";
import { WORKSPACES_UPDATED } from "./workspaceEvents";

export function usePresets() {
  const [presets, setPresets] = useState<SessionPreset[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reload = () => void api.listPresets().then(setPresets, (failure) => setError(String(failure)));
    reload();
    const subscriptions = [listen(PRESETS_UPDATED, reload), listen(WORKSPACES_UPDATED, reload)];
    return () => subscriptions.forEach((subscription) => void subscription.then((unlisten) => unlisten()));
  }, []);

  return { presets, error };
}
