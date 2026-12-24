import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import { listen as listenLocally, type EventCallback, type UnlistenFn } from "@tauri-apps/api/event";
import { activeMachine, activeMachineId, isOnThisMac, MACHINE_EVENT, THIS_MAC, type MachineEventPayload } from "./machines";

const REMOTE_COMMAND_NAMES: Record<string, string> = {
  view_chat_on_desktop: "view_chat",
  refresh_plan_usage: "plan_usage",
};

type Arguments = Record<string, unknown>;

const REMOTE_ARGUMENTS: Record<string, (args: Arguments) => Arguments> = {
  search_chats: (args) => args.query as Arguments,
};

const THIS_MAC_ONLY_COMMANDS = new Set([
  "add_project",
  "git_branches",
  "git_checkout",
  "git_create_branch",
  "remove_chat_worktree",
  "list_session_worktrees",
  "session_worktree_diff",
  "list_project_files",
  "pr_list",
  "pr_view",
  "pr_for_branch",
  "pr_checks",
  "pr_diff",
  "pr_merge",
  "pr_projects_for_repository",
  "reveal_project",
  "list_editors",
  "open_in_editor",
]);

function unavailableRemotely(command: string): Error {
  const machineName = activeMachine()?.name ?? "the other machine";
  return new Error(`${command.replaceAll("_", " ")} only works on This Mac, not on ${machineName}`);
}

export function callOn<T>(machineId: string, command: string, args: Arguments = {}): Promise<T> {
  if (machineId === THIS_MAC) return invoke<T>(command, args as InvokeArgs);
  if (THIS_MAC_ONLY_COMMANDS.has(command)) return Promise.reject(unavailableRemotely(command));
  const cmd = REMOTE_COMMAND_NAMES[command] ?? command;
  const remoteArgs = REMOTE_ARGUMENTS[command]?.(args) ?? args;
  return invoke<T>("machine_call", { machineId, cmd, args: remoteArgs });
}

export function call<T>(command: string, args: Arguments = {}): Promise<T> {
  return callOn<T>(activeMachineId(), command, args);
}

export async function listen<T>(name: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  const stopLocal = await listenLocally<T>(name, (event) => {
    if (isOnThisMac()) handler(event);
  });
  const stopRemote = await listenLocally<MachineEventPayload>(MACHINE_EVENT, ({ id, payload }) => {
    if (payload.name !== name || payload.machineId !== activeMachineId()) return;
    handler({ event: name, id, payload: payload.payload as T });
  });
  return () => {
    stopLocal();
    stopRemote();
  };
}
