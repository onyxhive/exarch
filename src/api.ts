import { invoke } from "@tauri-apps/api/core";
import type { AgentEvent, Capabilities } from "./agentEvents";
import type { ColorTone } from "./colorTones";
import type { GitTarget } from "./gitApi";
import type { PermissionMode } from "./permissionModes";
import type { UsageReport } from "./planUsage";
import type { UsageCosts } from "./usageCosts";
import type { PresetDraft, SessionPreset } from "./presets";
import type { Schedule, ScheduleDraft } from "./schedules";
import type {
  Chat,
  ImageAttachment,
  PermissionDecision,
  Project,
  Provider,
  RuleScope,
  Tag,
  TaskStatus,
  Workspace,
  WorkspaceLogo,
} from "./types";
import type { Transcript, VoiceStatus } from "./voice";

export interface ChatDraft {
  projectId: string;
  provider: Provider;
  command: string;
  model: string;
  effort: string;
  permissionMode: PermissionMode;
  fastMode?: boolean;
  ultracode?: boolean;
  agent?: string;
  title: string;
}

export interface ChatOptions {
  command: string;
  model: string;
  effort: string;
  permissionMode: PermissionMode;
  fastMode: boolean;
  ultracode: boolean;
  agent: string;
}

export type Settings = Record<string, string>;

export interface ChatSearchHit {
  chat: Chat;
  matchedIn: "title" | "user" | "agent";
  lineId: string | null;
  snippet: string;
}

export interface ChatSearchPage {
  hits: ChatSearchHit[];
  nextCursor: string | null;
}

export interface RemoteStatus {
  isEnabled: boolean;
  address: string | null;
  machineName: string | null;
  ownerLogin: string | null;
  token: string | null;
  error: string | null;
}

export const api = {
  listWorkspaces: () => invoke<Workspace[]>("list_workspaces"),
  createWorkspace: (name: string) => invoke<Workspace>("create_workspace", { name }),
  renameWorkspace: (workspaceId: string, name: string) => invoke<void>("rename_workspace", { workspaceId, name }),
  reorderWorkspaces: (workspaceIds: string[]) => invoke<void>("reorder_workspaces", { workspaceIds }),
  setWorkspaceLogo: (workspaceId: string, logo: WorkspaceLogo | null) =>
    invoke<void>("set_workspace_logo", { workspaceId, logo }),
  addProject: (workspaceId: string) => invoke<Project | null>("add_project", { workspaceId }),
  removeProject: (projectId: string) => invoke<void>("remove_project", { projectId }),
  listPresets: () => invoke<SessionPreset[]>("list_presets"),
  createPreset: (draft: PresetDraft) => invoke<SessionPreset>("create_preset", { draft }),
  renamePreset: (presetId: string, name: string) => invoke<SessionPreset>("rename_preset", { presetId, name }),
  deletePreset: (presetId: string) => invoke<void>("delete_preset", { presetId }),
  listSchedules: () => invoke<Schedule[]>("list_schedules"),
  createSchedule: (draft: ScheduleDraft) => invoke<Schedule>("create_schedule", { draft }),
  updateSchedule: (scheduleId: string, draft: ScheduleDraft) =>
    invoke<Schedule>("update_schedule", { scheduleId, draft }),
  setScheduleEnabled: (scheduleId: string, enabled: boolean) =>
    invoke<Schedule>("set_schedule_enabled", { scheduleId, enabled }),
  deleteSchedule: (scheduleId: string) => invoke<void>("delete_schedule", { scheduleId }),
  runSchedule: (scheduleId: string) => invoke<Schedule>("run_schedule", { scheduleId }),
  listTags: () => invoke<Tag[]>("list_tags"),
  createTag: (name: string, color: ColorTone) => invoke<Tag>("create_tag", { name, color }),
  setTagColor: (tagId: string, color: ColorTone) => invoke<void>("set_tag_color", { tagId, color }),
  attachTag: (workspaceId: string, tagId: string) => invoke<void>("attach_tag", { workspaceId, tagId }),
  detachTag: (workspaceId: string, tagId: string) => invoke<void>("detach_tag", { workspaceId, tagId }),
  listChats: () => invoke<Chat[]>("list_chats"),
  createChat: (draft: ChatDraft) => invoke<Chat>("create_chat", { draft }),
  setChatState: (chatId: string, state: TaskStatus) => invoke<Chat>("set_chat_state", { chatId, state }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),
  sendTestPhoneNotification: () => invoke<void>("send_test_phone_notification"),
  viewChatOnDesktop: (chatId: string | null) => invoke<void>("view_chat_on_desktop", { chatId }),
  sendMessage: (chatId: string, text: string, attachments: ImageAttachment[]) =>
    invoke<void>("send_message", { chatId, text, attachments }),
  interruptChat: (chatId: string) => invoke<void>("interrupt_chat", { chatId }),
  updateChatOptions: (chatId: string, options: ChatOptions) =>
    invoke<Chat>("update_chat_options", { chatId, options }),
  answerPermission: (chatId: string, requestId: string, decision: PermissionDecision, suggestion?: RuleScope) =>
    invoke<void>("answer_permission", { chatId, requestId, decision, suggestion }),
  answerQuestion: (chatId: string, requestId: string, answers: Record<string, string>) =>
    invoke<void>("answer_question", { chatId, requestId, answers }),
  loadChatHistory: (chatId: string) => invoke<AgentEvent[]>("load_chat_history", { chatId }),
  searchChats: (query: string, workspaceId: string, limit: number) =>
    invoke<ChatSearchPage>("search_chats", { query: { query, workspaceId, limit } }),
  discoverCapabilities: (command: string, projectId: string, model?: string) =>
    invoke<Capabilities>("discover_capabilities", { command, projectId, model }),
  listProjectFiles: (target: GitTarget) => invoke<string[]>("list_project_files", { target }),
  planUsage: (command: string) => invoke<UsageReport>("plan_usage", { command }),
  refreshPlanUsage: (command: string) => invoke<UsageReport>("refresh_plan_usage", { command }),
  usageCosts: () => invoke<UsageCosts>("usage_costs"),
  remoteStatus: () => invoke<RemoteStatus>("remote_status"),
  setRemoteEnabled: (enabled: boolean) => invoke<RemoteStatus>("set_remote_enabled", { enabled }),
  rotateRemoteToken: () => invoke<RemoteStatus>("rotate_remote_token"),
  voiceStatus: () => invoke<VoiceStatus>("voice_status"),
  prepareVoice: () => invoke<VoiceStatus>("prepare_voice"),
  startVoiceRecording: () => invoke<void>("start_voice_recording"),
  cancelVoiceRecording: () => invoke<void>("cancel_voice_recording"),
  sendVoiceRecording: (chatId: string) => invoke<Transcript>("send_voice_recording", { chatId }),
  transcribeVoiceRecording: () => invoke<Transcript>("transcribe_voice_recording"),
};
