import type { FileChange, GitChangedFile, GitStatus } from "@desktop/types";
import { parseUnifiedDiff } from "../../../src/diffText.ts";
import type { EditHunk } from "./editDiff";

export interface Commit {
  oid: string;
  shortOid: string;
  author: string;
  committedAt: number;
  summary: string;
}

const GH_NOT_INSTALLED = "gh-not-installed";
const GH_NOT_LOGGED_IN = "gh-not-logged-in";
const GH_MISSING_MESSAGE =
  "The GitHub CLI (gh) is not installed on this machine. Install it there to open pull requests.";
const GH_SIGNED_OUT_MESSAGE = "The GitHub CLI (gh) is not signed in on this machine. Run gh auth login there first.";
const MS_PER_SECOND = 1000;

const CHANGE_LETTER: Record<FileChange, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  renamed: "R",
  copied: "C",
  typeChanged: "T",
  untracked: "U",
  conflicted: "!",
};

export function changeLetterOf(change: FileChange): string {
  return CHANGE_LETTER[change];
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function syncLabelOf(status: GitStatus): string {
  if (!status.hasRemote) return "No remote";
  if (status.upstream === null) return status.branch ? "Not pushed yet" : "Detached";
  const parts = [];
  if (status.ahead > 0) parts.push(`${plural(status.ahead, "commit")} to push`);
  if (status.behind > 0) parts.push(`${status.behind} to pull`);
  return parts.length > 0 ? parts.join(", ") : "Up to date";
}

export function canPush(status: GitStatus): boolean {
  return status.hasRemote && status.branch !== null && (status.upstream === null || status.ahead > 0);
}

export function canOpenPullRequest(status: GitStatus): boolean {
  return status.hasRemote && status.branch !== null;
}

export function hunksFromDiff(text: string): EditHunk[] {
  return parseUnifiedDiff(text).flatMap((file) =>
    file.hunks.map((hunk) => hunk.lines.map(({ kind, text: line }) => ({ kind, text: line }))),
  );
}

export function ghProblemMessage(error: string | null): string | null {
  if (error?.includes(GH_NOT_INSTALLED)) return GH_MISSING_MESSAGE;
  if (error?.includes(GH_NOT_LOGGED_IN)) return GH_SIGNED_OUT_MESSAGE;
  return null;
}

export interface CommitPlan {
  files: string[] | null;
  allowedSecrets: string[];
}

function pathsOf(file: GitChangedFile): string[] {
  return file.originalPath ? [file.path, file.originalPath] : [file.path];
}

export function commitPlanOf(files: readonly GitChangedFile[], includedSecrets: readonly string[]): CommitPlan {
  if (!files.some((file) => file.isSecret)) return { files: null, allowedSecrets: [] };
  const isTaken = (file: GitChangedFile) => !file.isSecret || includedSecrets.includes(file.path);
  const taken = files.filter(isTaken);
  return {
    files: taken.flatMap(pathsOf),
    allowedSecrets: taken.filter((file) => file.isSecret).map((file) => file.path),
  };
}

export function committedAtMs(commit: Commit): number {
  return commit.committedAt * MS_PER_SECOND;
}
