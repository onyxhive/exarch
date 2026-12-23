import { useState, type FormEvent } from "react";
import {
  ArrowUpFromLine,
  ChevronDown,
  FileDiff,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestCreate,
} from "lucide-react";
import { gitMenuItems, type GitMenuAction } from "../gitActions";
import { gitApi, type GitTarget } from "../gitApi";
import type { ChatPullRequest, GitStatus } from "../types";
import { DiffStat, totalOf } from "./DiffStat";
import {
  DETAILS_ANCHORED_POPUP,
  DETAILS_CHEVRON,
  DETAILS_END,
  DETAILS_ICON,
  DETAILS_LABEL,
  DETAILS_ROW,
} from "./detailsStyles";
import { ChecksDot } from "./PrBadge";
import { checksPresentation, PR_STATE_PRESENTATION, prDisplayState } from "./prPresentation";
import { cn, GHOST_BUTTON, MENU_ITEM, MENU_POPUP, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";
import { usePopup } from "./usePopup";

type CommitMode = "commit" | "commitAndPush";

const MENU_ICONS: Record<GitMenuAction, typeof GitCommitHorizontal> = {
  commit: GitCommitHorizontal,
  push: ArrowUpFromLine,
  createPr: GitPullRequestCreate,
};

const MENU_LABELS: Record<GitMenuAction, string> = {
  commit: "Commit",
  push: "Push",
  createPr: "Open a pull request",
};

interface CommitFormProps {
  canPushAfterCommit: boolean;
  isBusy: boolean;
  onSubmit: (message: string, mode: CommitMode) => void;
}

function CommitForm({ canPushAfterCommit, isBusy, onSubmit }: CommitFormProps) {
  const [message, setMessage] = useState("");
  const isEmpty = !message.trim() || isBusy;

  function submitAs(mode: CommitMode) {
    if (message.trim()) onSubmit(message.trim(), mode);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    submitAs("commit");
  }

  return (
    <form onSubmit={submit} aria-label="Commit changes" className="flex flex-col gap-1.5 p-1">
      <textarea
        aria-label="Commit message"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoFocus
        rows={3}
        placeholder="Commit message…"
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && event.metaKey && submit(event)}
        className={cn(TEXT_INPUT, "h-auto resize-none py-1.5 text-[13px] leading-5")}
      />
      <div className="flex justify-end gap-1.5">
        {canPushAfterCommit && (
          <button
            type="button"
            disabled={isEmpty}
            className={cn(GHOST_BUTTON, "h-7 px-2.5 text-xs")}
            onClick={() => submitAs("commitAndPush")}
          >
            Commit and push
          </button>
        )}
        <button type="submit" disabled={isEmpty} className={cn(PRIMARY_BUTTON, "h-7 px-2.5 text-xs")}>
          Commit
        </button>
      </div>
    </form>
  );
}

function outcomeOfPush(status: GitStatus): string {
  return status.upstream ? `Pushed to ${status.upstream}` : "Pushed";
}

function canPushAfterCommit(status: GitStatus | null): boolean {
  if (!status?.branch || status.behind > 0) return false;
  return status.upstream !== null || status.hasRemote;
}

function fileCountLabel(count: number): string {
  if (count === 0) return "Nothing to commit";
  return count === 1 ? "1 file" : `${count} files`;
}

interface CommitRowProps {
  target: GitTarget;
  status: GitStatus | null;
  hasOpenPr: boolean;
  onStatusChanged: () => void;
  onCreatePr: () => void;
}

export function CommitRow({ target, status, hasOpenPr, onStatusChanged, onCreatePr }: CommitRowProps) {
  const popup = usePopup();
  const [isComposing, setIsComposing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; isError: boolean } | null>(null);
  const items = gitMenuItems({ status, isBusy, hasOpenPr });
  const fileCount = status?.files.length ?? 0;

  async function run(action: () => Promise<string>) {
    setIsBusy(true);
    setOutcome(null);
    try {
      setOutcome({ text: await action(), isError: false });
      setIsComposing(false);
    } catch (error) {
      setOutcome({ text: String(error).replace(/^git: /, ""), isError: true });
    } finally {
      setIsBusy(false);
      onStatusChanged();
    }
  }

  async function commit(message: string, mode: CommitMode) {
    const committed = await gitApi.commit(target, message);
    if (mode !== "commitAndPush") return `Committed ${committed.oid.slice(0, 7)}`;
    return outcomeOfPush(await gitApi.push(target));
  }

  const menuActions: Record<GitMenuAction, () => void> = {
    commit: () => setIsComposing(true),
    push: () => run(async () => outcomeOfPush(await gitApi.push(target))),
    createPr: onCreatePr,
  };

  function choose(action: GitMenuAction) {
    popup.close();
    menuActions[action]();
  }

  return (
    <>
      <div className="relative" ref={popup.rootRef}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={popup.isOpen}
          className={DETAILS_ROW}
          onClick={popup.toggle}
        >
          <GitCommitHorizontal aria-hidden className={DETAILS_ICON} />
          <span className={DETAILS_LABEL}>Commit</span>
          <ChevronDown aria-hidden className={DETAILS_CHEVRON} />
        </button>
        {popup.isOpen && (
          <div role="menu" aria-label="Commit" className={cn(MENU_POPUP, DETAILS_ANCHORED_POPUP)}>
            {items.length === 0 && <p className="px-[9px] py-[3px] text-soft">Reading the repository…</p>}
            {items.map((item) => {
              const Icon = MENU_ICONS[item.action];
              return (
                <button
                  key={item.action}
                  type="button"
                  role="menuitem"
                  className={MENU_ITEM}
                  disabled={item.isDisabled}
                  onClick={() => choose(item.action)}
                >
                  <Icon aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{MENU_LABELS[item.action]}</span>
                  {item.action === "commit" && (
                    <span className="shrink-0 ps-4 font-normal text-soft">{fileCountLabel(fileCount)}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {isComposing && (
        <CommitForm
          canPushAfterCommit={canPushAfterCommit(status)}
          isBusy={isBusy}
          onSubmit={(message, mode) => run(() => commit(message, mode))}
        />
      )}
      {outcome && (
        <p role="status" className={cn("px-2.5 py-1 text-xs", outcome.isError ? "text-bad-read" : "text-soft")}>
          {outcome.text}
        </p>
      )}
    </>
  );
}

export function ChangesRow({ status, onOpen }: { status: GitStatus | null; onOpen: () => void }) {
  const files = status?.files ?? [];
  return (
    <button type="button" className={DETAILS_ROW} title="Open changes (⌘D)" onClick={onOpen}>
      <FileDiff aria-hidden className={DETAILS_ICON} />
      <span className={DETAILS_LABEL}>Changes</span>
      <span className={DETAILS_END}>
        {files.length > 0 ? (
          <DiffStat added={totalOf(files, "added")} removed={totalOf(files, "removed")} />
        ) : (
          "None"
        )}
      </span>
    </button>
  );
}

export function PullRequestRow({ pr, onOpen }: { pr: ChatPullRequest; onOpen: () => void }) {
  const state = prDisplayState(pr.state, pr.isDraft);
  const checks = checksPresentation(pr.checks);
  const Icon = state === "merged" ? GitMerge : GitPullRequest;
  return (
    <button type="button" className={DETAILS_ROW} onClick={onOpen}>
      <Icon aria-hidden className={DETAILS_ICON} />
      <span className={DETAILS_LABEL}>Pull request</span>
      <span className={DETAILS_END}>
        {state !== "open" && <span>{PR_STATE_PRESENTATION[state].label}</span>}
        <span className="tabular-nums">#{pr.number}</span>
        {checks && <ChecksDot dotClass={checks.dotClass} label={checks.label} />}
      </span>
    </button>
  );
}

export function OpenPullRequestRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className={DETAILS_ROW} onClick={onOpen}>
      <GitPullRequest aria-hidden className={DETAILS_ICON} />
      <span className={DETAILS_LABEL}>Open a pull request</span>
    </button>
  );
}
