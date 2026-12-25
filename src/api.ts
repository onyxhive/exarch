import { invoke } from "@tauri-apps/api/core";
import { call } from "./backend";
import { isOnThisMac } from "./machines";
import type { AgentEvent, Capabilities } from "./agentEvents";
import type { MediaPiece } from "./chatMedia";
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

export interface Folder {
  name: string;
  path: string;
}

export interface FolderListing {
  path: string;
  parent: string | null;
  folders: Folder[];
}

const NO_ATTACHMENTS: ImageAttachment[] = [];

async function sendTranscriptRemotely(chatId: string): Promise<Transcript> {
  const transcript = await invoke<Transcript>("transcribe_voice_recording");
  if (transcript.text.trim()) {
    await call<void>("send_message", { chatId, text: transcript.text, attachments: NO_ATTACHMENTS });
  }
  return transcript;
}

export const api = {
  listWorkspaces: () => call<Workspace[]>("list_workspaces"),
  createWorkspace: (name: string) => call<Workspace>("create_workspace", { name }),
  renameWorkspace: (workspaceId: string, name: string) => call<void>("rename_workspace", { workspaceId, name }),
  reorderWorkspaces: (workspaceIds: string[]) => call<void>("reorder_workspaces", { workspaceIds }),
  setWorkspaceLogo: (workspaceId: string, logo: WorkspaceLogo | null) =>
    call<void>("set_workspace_logo", { workspaceId, logo }),
  addProject: (workspaceId: string) => call<Project | null>("add_project", { workspaceId }),
  addProjectPath: (workspaceId: string, path: string) => call<Project>("add_project_path", { workspaceId, path }),
  listFolders: (path: string | null) => call<FolderListing>("list_folders", { path }),
  removeProject: (projectId: string) => call<void>("remove_project", { projectId }),
  listPresets: () => call<SessionPreset[]>("list_presets"),
  createPreset: (draft: PresetDraft) => call<SessionPreset>("create_preset", { draft }),
  renamePreset: (presetId: string, name: string) => call<SessionPreset>("rename_preset", { presetId, name }),
  deletePreset: (presetId: string) => call<void>("delete_preset", { presetId }),
  listSchedules: () => call<Schedule[]>("list_schedules"),
  createSchedule: (draft: ScheduleDraft) => call<Schedule>("create_schedule", { draft }),
  updateSchedule: (scheduleId: string, draft: ScheduleDraft) =>
    call<Schedule>("update_schedule", { scheduleId, draft }),
  setScheduleEnabled: (scheduleId: string, enabled: boolean) =>
    call<Schedule>("set_schedule_enabled", { scheduleId, enabled }),
  deleteSchedule: (scheduleId: string) => call<void>("delete_schedule", { scheduleId }),
  runSchedule: (scheduleId: string) => call<Schedule>("run_schedule", { scheduleId }),
  listTags: () => call<Tag[]>("list_tags"),
  createTag: (name: string, color: ColorTone) => call<Tag>("create_tag", { name, color }),
  setTagColor: (tagId: string, color: ColorTone) => call<void>("set_tag_color", { tagId, color }),
  attachTag: (workspaceId: string, tagId: string) => call<void>("attach_tag", { workspaceId, tagId }),
  detachTag: (workspaceId: string, tagId: string) => call<void>("detach_tag", { workspaceId, tagId }),
  listChats: () => call<Chat[]>("list_chats"),
  createChat: (draft: ChatDraft) => call<Chat>("create_chat", { draft }),
  setChatState: (chatId: string, state: TaskStatus) => call<Chat>("set_chat_state", { chatId, state }),
  createSideChat: (chatId: string) => call<Chat>("create_side_chat", { chatId }),
  listSideChats: (chatId: string) => call<Chat[]>("list_side_chats", { chatId }),
  summarizeSideChat: (sideChatId: string) => call<string>("summarize_side_chat", { chatId: sideChatId }),
  closeSideChat: (sideChatId: string) => call<Chat>("set_chat_state", { chatId: sideChatId, state: "done" }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),
  viewChatOnDesktop: (chatId: string | null) => call<void>("view_chat_on_desktop", { chatId }),
  sendMessage: (chatId: string, text: string, attachments: ImageAttachment[]) =>
    call<void>("send_message", { chatId, text, attachments }),
  interruptChat: (chatId: string) => call<void>("interrupt_chat", { chatId }),
  updateChatOptions: (chatId: string, options: ChatOptions) =>
    call<Chat>("update_chat_options", { chatId, options }),
  answerPermission: (chatId: string, requestId: string, decision: PermissionDecision, suggestion?: RuleScope) =>
    call<void>("answer_permission", { chatId, requestId, decision, suggestion }),
  answerQuestion: (chatId: string, requestId: string, answers: Record<string, string>) =>
    call<void>("answer_question", { chatId, requestId, answers }),
  loadChatHistory: (chatId: string) => call<AgentEvent[]>("load_chat_history", { chatId }),
  loadChatMedia: (chatId: string, path: string, offset: number) =>
    call<MediaPiece>("load_chat_media", { chatId, path, offset }),
  searchChats: (query: string, workspaceId: string, limit: number) =>
    call<ChatSearchPage>("search_chats", { query: { query, workspaceId, limit } }),
  discoverCapabilities: (command: string, projectId: string, model?: string) =>
    call<Capabilities>("discover_capabilities", { command, projectId, model }),
  listProjectFiles: (target: GitTarget) => call<string[]>("list_project_files", { target }),
  planUsage: (command: string) => call<UsageReport>("plan_usage", { command }),
  refreshPlanUsage: (command: string) => call<UsageReport>("refresh_plan_usage", { command }),
  usageCosts: () => call<UsageCosts>("usage_costs"),
  remoteStatus: () => invoke<RemoteStatus>("remote_status"),
  setRemoteEnabled: (enabled: boolean) => invoke<RemoteStatus>("set_remote_enabled", { enabled }),
  rotateRemoteToken: () => invoke<RemoteStatus>("rotate_remote_token"),
  voiceStatus: () => invoke<VoiceStatus>("voice_status"),
  prepareVoice: () => invoke<VoiceStatus>("prepare_voice"),
  startVoiceRecording: () => invoke<void>("start_voice_recording"),
  cancelVoiceRecording: () => invoke<void>("cancel_voice_recording"),
  sendVoiceRecording: (chatId: string) =>
    isOnThisMac() ? invoke<Transcript>("send_voice_recording", { chatId }) : sendTranscriptRemotely(chatId),
  transcribeVoiceRecording: () => invoke<Transcript>("transcribe_voice_recording"),
};
