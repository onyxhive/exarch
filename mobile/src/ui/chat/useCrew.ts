import { useMemo } from "react";
import { isTurnActiveStatus } from "@desktop/status";
import type { FeedItem } from "@desktop/types";
import { useChat, useChatFeed } from "@/hive/chats";
import type { HiveClient } from "@/hive/client";
import { useHiveStatus } from "@/hive/connections";
import { useChatAgents } from "@/hive/useChatAgents";
import { agentState, crewOf, type CrewMate } from "./crew";
import { useStableList } from "./useStableList";

function isCrewItem(item: FeedItem): boolean {
  return item.kind === "user" || item.kind === "subagent" || item.kind === "permission";
}

export function useCrew(client: HiveClient, chatId: string) {
  const isOnline = useHiveStatus(client) === "online";
  const { chat } = useChat(client, chatId);
  const { feed, isLoadingLatest } = useChatFeed(client, chatId);
  const items = useStableList(useMemo(() => feed.items.filter(isCrewItem), [feed.items]));
  const agents = useChatAgents(client, chatId, items as FeedItem[]);
  const isTurnActive = chat !== null && isTurnActiveStatus(chat.state);
  const everyone = useMemo(
    () => agents.map((agent): CrewMate => ({ agent, state: agentState(agent, isTurnActive) })),
    [agents, isTurnActive],
  );
  const latest = useMemo(() => crewOf(agents, items, isTurnActive), [agents, items, isTurnActive]);
  return { everyone, latest, isLoading: isLoadingLatest && isOnline };
}
