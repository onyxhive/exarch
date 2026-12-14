import { useMemo } from "react";
import type { HiveClient } from "./client";
import { useHiveQuery } from "./connections";
import { editedStepsOf, fileEditsOf } from "./editDiff";
import { FULL_HISTORY_COMMAND } from "./historyPages";
import type { LineEvent } from "./loadBuffer";

export function useChatChanges(client: HiveClient, chatId: string) {
  const history = useHiveQuery<LineEvent[]>(client, FULL_HISTORY_COMMAND, { chatId });
  const files = useMemo(() => (history.data ? fileEditsOf(editedStepsOf(history.data)) : null), [history.data]);
  return { files, error: history.error };
}
