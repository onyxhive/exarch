import { useEffect, useState } from "react";
import { PRESETS_UPDATED, type SessionPreset } from "@desktop/presets";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import type { HiveClient } from "./client";
import { useHiveEvent, useHiveStatus } from "./connections";

const LIST_PRESETS = "list_presets";

export function usePresets(client: HiveClient): SessionPreset[] {
  const status = useHiveStatus(client);
  const [presets, setPresets] = useState<SessionPreset[]>([]);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((current) => current + 1);
  useHiveEvent(client, PRESETS_UPDATED, reload);
  useHiveEvent(client, WORKSPACES_UPDATED, reload);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    client.call<SessionPreset[]>(LIST_PRESETS).then(
      (listed) => isCurrent && setPresets(listed),
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, status, revision]);

  return presets;
}
