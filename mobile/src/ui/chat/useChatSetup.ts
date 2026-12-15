import { useCallback, useMemo } from "react";
import type { ChatOptions } from "@desktop/api";
import { needsRespawn, RESPAWN_LOCKED } from "@desktop/liveOptions";
import { isTurnActiveStatus } from "@desktop/status";
import type { Chat } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { errorMessage } from "@/hive/connections";
import { useHiveCapabilities, useHiveUltracode } from "@/hive/optionsHooks";
import { setupListsOf } from "./setupLists";

interface ChatSetupInput {
  client: HiveClient;
  chat: Chat | null;
  onChanged: (chat: Chat) => void;
  onProblem: (message: string) => void;
}

function optionsOf(chat: Chat): ChatOptions {
  const { command, model, effort, permissionMode, fastMode, ultracode, agent } = chat;
  return { command, model, effort, permissionMode, fastMode, ultracode, agent };
}

export function useChatSetup({ client, chat, onChanged, onProblem }: ChatSetupInput) {
  const command = chat?.command ?? "";
  const { capabilities } = useHiveCapabilities(client, command, chat?.projectId);
  const isUltracodeAvailable = useHiveUltracode(client, command, chat?.projectId, chat?.model ?? "");
  const options = chat && optionsOf(chat);
  const model = chat?.model ?? "";
  const lists = useMemo(
    () => setupListsOf({ capabilities, model, isUltracodeAvailable }),
    [capabilities, model, isUltracodeAvailable],
  );

  const change = useCallback(
    async (picked: Partial<ChatOptions>) => {
      if (!chat) return;
      const current = optionsOf(chat);
      if (isTurnActiveStatus(chat.state) && needsRespawn(current, picked)) {
        onProblem(RESPAWN_LOCKED);
        return;
      }
      try {
        const changed = { chatId: chat.id, options: { ...current, ...picked } };
        onChanged(await client.call<Chat>("update_chat_options", changed));
      } catch (failure) {
        onProblem(errorMessage(failure));
      }
    },
    [client, chat, onChanged, onProblem],
  );

  return { options, lists, change };
}
