import { useMemo, useState } from "react";
import { router } from "expo-router";
import type { ChatDraft, ChatOptions } from "@desktop/api";
import { modelChoices, pickOption } from "@desktop/agentChoices";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "@desktop/agentOptions";
import { MAIN_AGENT, pickAgent } from "@desktop/agentTypes";
import { DEFAULT_PERMISSION_MODE } from "@desktop/permissionModes";
import { commandsByRecentUse } from "@desktop/planUsage";
import type { SessionPreset } from "@desktop/presets";
import { titleFrom } from "@desktop/tasks";
import type { Chat, ImageAttachment } from "@desktop/types";
import { useRecentChats } from "@/hive/chats";
import { cacheKeyOf, errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { readCached, writeCached } from "@/hive/deviceCache";
import { isStoredRecord, newSessionPicksKey, rememberedPicks } from "@/hive/newSessionPicks";
import { useHiveCapabilities, useHiveUltracode } from "@/hive/optionsHooks";
import { useWorkspaces } from "@/hive/workspaceList";
import { setupListsOf } from "./setupLists";
import { keepUnsent, outboxKey } from "./useOutbox";

interface NewChatInput {
  connection: HiveConnection;
  workspaceId?: string;
  projectId?: string;
  onProblem: (message: string) => void;
}

const PHOTO_ONLY_TITLE = "Photo";
const DEFAULT_OPTIONS: Omit<ChatOptions, "command"> = {
  model: DEFAULT_MODEL,
  effort: DEFAULT_EFFORT,
  permissionMode: DEFAULT_PERMISSION_MODE,
  fastMode: false,
  ultracode: false,
  agent: MAIN_AGENT,
};

export function useNewChat({ connection, workspaceId, projectId, onProblem }: NewChatInput) {
  const { hive, client, connectionId } = connection;
  const isOnline = useHiveStatus(client) === "online";
  const chats = useRecentChats(client);
  const { workspaces } = useWorkspaces(connectionId, client);
  const [picksKey] = useState(() => newSessionPicksKey(cacheKeyOf(client)));
  const [remembered] = useState(() => rememberedPicks(readCached(picksKey, isStoredRecord)));
  const [place, setPlace] = useState({
    workspaceId: workspaceId ?? remembered.workspaceId,
    projectId: projectId ?? remembered.projectId,
  });
  const [picks, setPicks] = useState<Partial<ChatOptions>>(remembered.options);
  const [isStarting, setIsStarting] = useState(false);

  const workspace = workspaces?.find(({ id }) => id === place.workspaceId) ?? workspaces?.[0] ?? null;
  const project = workspace?.projects.find(({ id }) => id === place.projectId) ?? workspace?.projects[0] ?? null;
  const commands = useMemo(() => commandsByRecentUse([...chats]), [chats]);
  const preferred: ChatOptions = { ...DEFAULT_OPTIONS, command: commands[0], ...picks };
  const { capabilities, problem: loginProblem } = useHiveCapabilities(client, preferred.command, project?.id);
  const model = capabilities
    ? pickOption(modelChoices(capabilities.models).map(({ value }) => value), preferred.model, DEFAULT_MODEL)
    : preferred.model;
  const isUltracodeAvailable = useHiveUltracode(client, preferred.command, project?.id, model);
  const lists = setupListsOf({ commands, capabilities, model, isUltracodeAvailable });
  const options: ChatOptions = capabilities
    ? {
        ...preferred,
        model,
        effort: pickOption(lists.efforts, preferred.effort, DEFAULT_EFFORT),
        agent: pickAgent(lists.agents, preferred.agent),
        ultracode: preferred.ultracode && isUltracodeAvailable,
      }
    : preferred;

  function changeOptions(change: Partial<ChatOptions>) {
    setPicks((current) => ({ ...current, ...change }));
  }

  function applyPreset(preset: SessionPreset) {
    setPlace({ workspaceId: preset.workspaceId, projectId: preset.projectId });
    setPicks(preset.options);
  }

  async function start(text: string, photos: readonly ImageAttachment[]): Promise<boolean> {
    if (!project || !workspace) return false;
    const title = titleFrom(text) || PHOTO_ONLY_TITLE;
    const draft: ChatDraft = { ...options, projectId: project.id, provider: "Claude Code", title };
    setIsStarting(true);
    try {
      const chat = await client.call<Chat>("create_chat", { draft });
      writeCached(picksKey, JSON.stringify({ workspaceId: workspace.id, projectId: project.id, options }));
      await client
        .call("send_message", { chatId: chat.id, text, attachments: photos })
        .catch(() => keepUnsent(outboxKey(client, chat.id), text, photos));
      router.replace({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: chat.id } });
      return true;
    } catch (failure) {
      onProblem(errorMessage(failure));
      setIsStarting(false);
      return false;
    }
  }

  return {
    isOnline,
    isStarting,
    workspaces,
    workspace,
    project,
    options,
    lists,
    loginProblem,
    changeOptions,
    pickPlace: setPlace,
    applyPreset,
    start,
  };
}
