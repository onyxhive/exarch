import { useEffect, useState } from "react";
import type { ChatOptions } from "@desktop/api";
import { effortOptionsFor, modelChoices, pickOption } from "@desktop/agentChoices";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "@desktop/agentOptions";
import { MAIN_AGENT, pickAgent } from "@desktop/agentTypes";
import { DEFAULT_PERMISSION_MODE } from "@desktop/permissionModes";
import { commandsByRecentUse } from "@desktop/planUsage";
import { SCHEDULES_UPDATED, type Schedule } from "@desktop/schedules";
import type { AgentOptionLists } from "@/ui/AgentOptionControls";
import { useChats } from "./chats";
import type { HiveClient } from "./client";
import { errorMessage, useHiveEvent, useHiveStatus } from "./connections";
import { lacksCommand } from "./historyPages";
import { useHiveCapabilities, useHiveUltracode, type CapabilityState } from "./optionsHooks";

export const LIST_SCHEDULES = "list_schedules";
export const NEW_SCHEDULE_ID = "new";
const OUTDATED_HIVE_MESSAGE = "Update Onyx Hive on this machine to use schedules";
const BASE_OPTIONS: Omit<ChatOptions, "command"> = {
  model: DEFAULT_MODEL,
  effort: DEFAULT_EFFORT,
  permissionMode: DEFAULT_PERMISSION_MODE,
  fastMode: false,
  ultracode: false,
  agent: MAIN_AGENT,
};

export interface ScheduleList {
  schedules: Schedule[] | null;
  error: string | null;
}

export function scheduleProblemOf(failure: unknown): string {
  return lacksCommand(failure) ? OUTDATED_HIVE_MESSAGE : errorMessage(failure);
}

export function useSchedules(client: HiveClient): ScheduleList {
  const status = useHiveStatus(client);
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<ScheduleList>({ schedules: null, error: null });

  useHiveEvent(client, SCHEDULES_UPDATED, () => setRevision((current) => current + 1));

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    client.call<Schedule[]>(LIST_SCHEDULES, {}).then(
      (schedules) => isCurrent && setList({ schedules, error: null }),
      (failure) => isCurrent && setList((current) => ({ ...current, error: scheduleProblemOf(failure) })),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, status, revision]);

  return list;
}

export interface ResolvedOptions {
  options: ChatOptions;
  lists: AgentOptionLists;
  capabilityState: CapabilityState;
}

export function useResolvedOptions(
  client: HiveClient,
  picks: Partial<ChatOptions>,
  projectId: string | undefined,
): ResolvedOptions {
  const { chats } = useChats(client);
  const commands = commandsByRecentUse(chats);
  const preferred: ChatOptions = { ...BASE_OPTIONS, command: commands[0], ...picks };
  const capabilityState = useHiveCapabilities(client, preferred.command, projectId);
  const models = capabilityState.capabilities?.models ?? [];
  const agents = capabilityState.capabilities?.agents ?? [];
  const model = pickOption(
    modelChoices(models).map((choice) => choice.value),
    preferred.model,
    DEFAULT_MODEL,
  );
  const isUltracodeAvailable = useHiveUltracode(client, preferred.command, projectId, model);
  const efforts = effortOptionsFor(models.find((candidate) => candidate.value === model));
  const options: ChatOptions = {
    ...preferred,
    model,
    effort: pickOption(efforts, preferred.effort, DEFAULT_EFFORT),
    agent: pickAgent(agents, preferred.agent),
    ultracode: preferred.ultracode && isUltracodeAvailable,
  };
  return { options, lists: { commands, models, agents, isUltracodeAvailable }, capabilityState };
}
