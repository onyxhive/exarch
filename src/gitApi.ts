import { invoke } from "@tauri-apps/api/core";
import type {
  Chat,
  CommitResult,
  Editor,
  EditorId,
  GitBranches,
  GitDiff,
  GitStatus,
  MergeMethod,
  PrAuthorFilter,
  PrCheck,
  PrState,
  PullRequest,
  PullRequestDetail,
  PullRequestDraft,
  SessionWorktree,
  Subagent,
} from "./types";

export const PRS_UPDATED = "prs-updated";
export const PREFERRED_EDITOR_SETTING = "preferredEditor";
export const WORK_IN_WORKTREES_SETTING = "workInWorktrees";
export const PR_AUTHOR_FILTER_SETTING = "prAuthorFilter";
export const GH_NOT_INSTALLED = "gh-not-installed";
export const GH_NOT_LOGGED_IN = "gh-not-logged-in";

export type GitTarget = { project: string } | { chat: string };

export type GhProblem = typeof GH_NOT_INSTALLED | typeof GH_NOT_LOGGED_IN;

export function ghProblemOf(error: unknown): GhProblem | null {
  const message = String(error);
  if (message.startsWith(GH_NOT_INSTALLED)) return GH_NOT_INSTALLED;
  if (message.startsWith(GH_NOT_LOGGED_IN)) return GH_NOT_LOGGED_IN;
  return null;
}

export const gitApi = {
  status: (target: GitTarget) => invoke<GitStatus>("git_status", { target }),
  branches: (target: GitTarget) => invoke<GitBranches>("git_branches", { target }),
  checkout: (target: GitTarget, branch: string, force = false) =>
    invoke<GitStatus>("git_checkout", { target, branch, force }),
  createBranch: (target: GitTarget, name: string, from: string | null = null, force = false) =>
    invoke<GitStatus>("git_create_branch", { target, name, from, force }),
  commit: (target: GitTarget, message: string, files: string[] | null = null) =>
    invoke<CommitResult>("git_commit", { target, message, files }),
  push: (target: GitTarget) => invoke<GitStatus>("git_push", { target }),
  removeChatWorktree: (chatId: string) => invoke<Chat>("remove_chat_worktree", { chatId }),
  sessionWorktrees: (chatId: string) => invoke<SessionWorktree[]>("list_session_worktrees", { chatId }),
  sessionWorktreeDiff: (chatId: string, worktreePath: string, file: string | null) =>
    invoke<GitDiff>("session_worktree_diff", { chatId, worktreePath, file }),
};

export const prApi = {
  list: (projectId: string, state: PrState = "open", author: PrAuthorFilter = "everyone") =>
    invoke<PullRequest[]>("pr_list", { projectId, state, author }),
  view: (projectId: string, number: number) => invoke<PullRequestDetail>("pr_view", { projectId, number }),
  forBranch: (projectId: string, branch: string) =>
    invoke<PullRequest | null>("pr_for_branch", { projectId, branch }),
  checks: (projectId: string, number: number) => invoke<PrCheck[]>("pr_checks", { projectId, number }),
  diff: (projectId: string, number: number) => invoke<GitDiff>("pr_diff", { projectId, number }),
  create: (target: GitTarget, draft: PullRequestDraft) => invoke<PullRequestDetail>("pr_create", { target, draft }),
  merge: (projectId: string, number: number, method: MergeMethod) =>
    invoke<void>("pr_merge", { projectId, number, method }),
  projectsForRepository: (owner: string, name: string) =>
    invoke<string[]>("pr_projects_for_repository", { owner, name }),
};

export const agentApi = {
  subagents: (chatId: string) => invoke<Subagent[]>("list_subagents", { chatId }),
};

export const desktopApi = {
  revealProject: (target: GitTarget) => invoke<void>("reveal_project", { target }),
  editors: () => invoke<Editor[]>("list_editors"),
  openInEditor: (target: GitTarget, editorId: EditorId) => invoke<void>("open_in_editor", { target, editorId }),
};

