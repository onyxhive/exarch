import { useEffect, useMemo, useState } from "react";
import { CHAT_EVENT, type ChatEventPayload } from "@desktop/agentEvents";
import type { FeedItem, Subagent } from "@desktop/types";
import { changesAgentList, chatAgents, type ChatAgent } from "./chatAgents";
import type { HiveClient } from "./client";
import { useHiveEvent, useHiveStatus } from "./connections";

const NONE: readonly Subagent[] = [];

export function useChatAgents(client: HiveClient, chatId: string, items: readonly FeedItem[]): ChatAgent[] {
  const status = useHiveStatus(client);
  const [listed, setListed] = useState(NONE);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    client.call<Subagent[]>("list_subagents", { chatId }).then(
      (subagents) => isCurrent && setListed(subagents),
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, status, revision]);

  useHiveEvent<ChatEventPayload>(client, CHAT_EVENT, (payload) => {
    if (payload.chatId === chatId && changesAgentList(payload.event.kind)) setRevision((current) => current + 1);
  });

  return useMemo(() => chatAgents(items, listed), [items, listed]);
}
