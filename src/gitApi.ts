import { call } from "./backend";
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
  status: (target: GitTarget) => call<GitStatus>("git_status", { target }),
  branches: (target: GitTarget) => call<GitBranches>("git_branches", { target }),
  checkout: (target: GitTarget, branch: string, force = false) =>
    call<GitStatus>("git_checkout", { target, branch, force }),
  createBranch: (target: GitTarget, name: string, from: string | null = null, force = false) =>
    call<GitStatus>("git_create_branch", { target, name, from, force }),
  commit: (target: GitTarget, message: string, files: string[] | null = null) =>
    call<CommitResult>("git_commit", { target, message, files }),
  push: (target: GitTarget) => call<GitStatus>("git_push", { target }),
  removeChatWorktree: (chatId: string) => call<Chat>("remove_chat_worktree", { chatId }),
  sessionWorktrees: (chatId: string) => call<SessionWorktree[]>("list_session_worktrees", { chatId }),
  sessionWorktreeDiff: (chatId: string, worktreePath: string, file: string | null) =>
    call<GitDiff>("session_worktree_diff", { chatId, worktreePath, file }),
};

export const prApi = {
  list: (projectId: string, state: PrState = "open", author: PrAuthorFilter = "everyone") =>
    call<PullRequest[]>("pr_list", { projectId, state, author }),
  view: (projectId: string, number: number) => call<PullRequestDetail>("pr_view", { projectId, number }),
  forBranch: (projectId: string, branch: string) =>
    call<PullRequest | null>("pr_for_branch", { projectId, branch }),
  checks: (projectId: string, number: number) => call<PrCheck[]>("pr_checks", { projectId, number }),
  diff: (projectId: string, number: number) => call<GitDiff>("pr_diff", { projectId, number }),
  create: (target: GitTarget, draft: PullRequestDraft) => call<PullRequestDetail>("pr_create", { target, draft }),
  merge: (projectId: string, number: number, method: MergeMethod) =>
    call<void>("pr_merge", { projectId, number, method }),
  projectsForRepository: (owner: string, name: string) =>
    call<string[]>("pr_projects_for_repository", { owner, name }),
};

export const agentApi = {
  subagents: (chatId: string) => call<Subagent[]>("list_subagents", { chatId }),
};

export const desktopApi = {
  revealProject: (target: GitTarget) => call<void>("reveal_project", { target }),
  editors: () => call<Editor[]>("list_editors"),
  openInEditor: (target: GitTarget, editorId: EditorId) => call<void>("open_in_editor", { target, editorId }),
};

