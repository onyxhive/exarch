import type { ColorTone } from "./colorTones";
import type { PermissionMode } from "./permissionModes";

export type TaskStatus = "permission" | "question" | "review" | "running" | "failed" | "done";

export type Provider = "Claude Code" | "Codex";

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  path: string;
}

export interface Tag {
  id: string;
  name: string;
  color: ColorTone;
}

export interface WorkspaceLogo {
  mediaType: string;
  dataBase64: string;
}

export interface Workspace {
  id: string;
  name: string;
  position: number;
  projects: Project[];
  tags: Tag[];
  logo: WorkspaceLogo | null;
}

export interface Chat {
  id: string;
  workspaceId: string;
  projectId: string;
  provider: Provider;
  command: string;
  model: string;
  effort: string;
  permissionMode: PermissionMode;
  fastMode: boolean;
  ultracode: boolean;
  agent: string;
  sessionId: string;
  title: string;
  state: TaskStatus;
  createdAt: number;
  updatedAt: number;
  lastUserMessageAt: number;
  branch: string | null;
  worktreePath: string | null;
  isWorktreeRemoved: boolean;
  pr?: ChatPullRequest | null;
}

export type PermissionDecision = "once" | "always" | "deny";

export type RuleScope = "session" | "localSettings";

export interface RuleChoice {
  label: string;
  value: RuleScope;
}

export interface ImageAttachment {
  mediaType: string;
  dataBase64: string;
  name?: string;
}

export interface TextEdit {
  oldText: string;
  newText: string;
  isClipped: boolean;
}

export interface Step {
  id: string;
  verb: string;
  detail: string;
  description: string;
  isNested: boolean;
  isFailed: boolean;
  decision?: PermissionDecision;
  filePath?: string | null;
  edits?: TextEdit[];
}

export interface QuestionOption {
  label: string;
  description: string;
}

export interface Question {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
}

export type FeedItem = { id: string } & (
  | { kind: "user"; text: string; time: string; happenedAt?: number; images?: ImageAttachment[] }
  | {
      kind: "agent";
      messageId: string;
      blockIndex: number;
      markdown: string;
      isFinal: boolean;
      time: string;
      happenedAt?: number;
    }
  | { kind: "steps"; files: number; steps: Step[]; time: string }
  | { kind: "interrupted" }
  | { kind: "turnEnd" }
  | { kind: "note"; text: string }
  | {
      kind: "permission";
      requestId: string;
      toolUseId: string | null;
      requester: string;
      action: string;
      target: string;
      isShell: boolean;
      reason: string;
      suggestions: RuleChoice[];
      since: number;
    }
  | { kind: "question"; requestId: string; questions: Question[]; since: number }
  | {
      kind: "subagent";
      toolUseId: string;
      agentType: string;
      description: string;
      status: SubagentStatus;
      lastTool: string | null;
      summary: string | null;
      steps: Step[];
    }
);

export interface RunningShell {
  toolUseId: string;
  command: string;
  description: string;
  startedAt: number;
  isBackground: boolean;
}

export interface Work {
  runningNow: string;
  shells: RunningShell[];
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  projectId: string;
  provider: Provider;
  command: string;
  model: string;
  effort: string;
  permissionMode: PermissionMode;
  fastMode: boolean;
  ultracode: boolean;
  agent: string;
  elapsed: string;
  workingSince: number;
  lastUserMessageAt: number;
  feed: FeedItem[];
  work: Work;
  branch: string | null;
  worktreePath: string | null;
  isWorktreeRemoved: boolean;
  pr: ChatPullRequest | null;
}

export type SuggestionKind = "command" | "agent" | "folder" | "file";

export interface Suggestion {
  kind: SuggestionKind;
  value: string;
  hint: string;
  description: string;
}

export type NotificationTone = TaskStatus | "error";

export interface Toast {
  id: string;
  taskId: string;
  projectId?: string;
  headline: string;
  detail: string;
  tone: NotificationTone;
}

export interface NotificationEntry extends Toast {
  createdAt: number;
  isRead: boolean;
}

export type FileChange =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "copied"
  | "typeChanged"
  | "untracked"
  | "conflicted";

export interface GitChangedFile {
  path: string;
  originalPath: string | null;
  change: FileChange;
  isStaged: boolean;
  isUnstaged: boolean;
  added: number;
  removed: number;
  isSecret: boolean;
}

export interface GitStatus {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  aheadOfDefault: number;
  hasRemote: boolean;
  files: GitChangedFile[];
}

export interface GitBranch {
  name: string;
  isRemote: boolean;
  isCurrent: boolean;
  upstream: string | null;
  lastCommitAt: number;
}

export interface GitBranches {
  current: string | null;
  branches: GitBranch[];
}

export interface GitDiff {
  text: string;
  isTruncated: boolean;
}

export interface CommitResult {
  oid: string;
  summary: string;
}

export interface DiffFile {
  path: string;
  added: number;
  removed: number;
}

export interface SessionWorktree {
  path: string;
  name: string;
  branch: string | null;
  isChatRoot: boolean;
  files: DiffFile[];
}

export type PrState = "open" | "closed" | "merged" | "all";

export type PrAuthorFilter = "everyone" | "mine" | "review-requested";

export type MergeMethod = "merge" | "squash" | "rebase";

export interface ChecksSummary {
  total: number;
  passed: number;
  failed: number;
  pending: number;
}

export interface PrAuthor {
  login: string;
}

export interface PullRequest {
  number: number;
  title: string;
  state: string;
  headRefName: string;
  baseRefName: string;
  author: PrAuthor;
  isDraft: boolean;
  reviewDecision: string | null;
  checks: ChecksSummary;
  url: string;
  updatedAt: string;
}

export interface PrFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface PrComment {
  author: PrAuthor;
  body: string;
  createdAt: string;
}

export interface PrReview {
  author: PrAuthor;
  state: string;
  body: string;
  submittedAt: string;
}

export interface PullRequestDetail extends PullRequest {
  body: string;
  files: PrFile[];
  comments: PrComment[];
  reviews: PrReview[];
  mergeable: string;
}

export interface PrCheck {
  name: string;
  state: string;
  bucket: string;
  link: string;
  workflow: string;
  description: string;
  startedAt: string;
  completedAt: string;
}

export interface PullRequestDraft {
  title: string;
  body?: string;
  base?: string | null;
  draft?: boolean;
}

export interface ChatPullRequest {
  number: number;
  state: string;
  isDraft: boolean;
  url: string;
  checks: ChecksSummary;
}

export type SubagentStatus = "running" | "completed" | "failed";

export interface Subagent {
  toolUseId: string;
  agentType: string;
  description: string;
  status: SubagentStatus;
  lastTool: string | null;
  summary: string | null;
  startedAt: string | null;
  lastActivityAt: string | null;
}

export type EditorId =
  | "vscode"
  | "cursor"
  | "zed"
  | "windsurf"
  | "sublimeText"
  | "xcode"
  | "intellijIdea"
  | "webstorm"
  | "rustRover"
  | "goland"
  | "pycharm"
  | "datagrip"
  | "fleet"
  | "nova"
  | "terminal"
  | "ghostty"
  | "iterm"
  | "warp";

export interface Editor {
  id: EditorId;
  name: string;
  appPath: string;
}

export interface ProjectScript {
  id: string;
  projectId: string;
  name: string;
  command: string;
  position: number;
}

export type ScriptStream = "stdout" | "stderr";

export interface ScriptOutput {
  scriptId: string;
  runId: string;
  line: string;
  stream: ScriptStream;
}

export interface ScriptExited {
  scriptId: string;
  runId: string;
  code: number | null;
}
