import { useEffect, useMemo } from "react";
import { CHAT_EVENT, type ChatEventPayload } from "@desktop/agentEvents";
import type { HiveClient } from "./client";
import { useHiveEvent, useHiveQuery } from "./connections";
import { editedStepsOf, fileEditsOf } from "./editDiff";
import { FULL_HISTORY_COMMAND } from "./historyPages";
import { withLiveChange } from "./liveChanges";
import type { LineEvent } from "./loadBuffer";

export function useChatChanges(client: HiveClient, chatId: string) {
  const history = useHiveQuery<readonly LineEvent[]>(client, FULL_HISTORY_COMMAND, { chatId });
  const { setData } = history;
  const files = useMemo(() => (history.data ? fileEditsOf(editedStepsOf(history.data)) : null), [history.data]);

  useEffect(() => client.watchChat(chatId), [client, chatId]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, (payload) => {
    if (payload.chatId !== chatId) return;
    setData((current) => current && withLiveChange(current, payload.event));
  });

  return { files, error: history.error };
}
