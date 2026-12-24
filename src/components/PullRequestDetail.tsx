import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, ChevronDown, Circle, X, type LucideIcon } from "lucide-react";
import { ghProblemOf, prApi } from "../gitApi";
import { elapsedSince } from "../tasks";
import type { MergeMethod, PrCheck, PullRequestDetail as Detail } from "../types";
import { usePr } from "../useGit";
import { useLoaded } from "../useLoaded";
import { MERGE_METHOD_LABELS, MERGE_METHODS, useMergeMethod } from "../useMergeMethod";
import { Dialog } from "./Dialog";
import { DiffStat } from "./DiffStat";
import { GhProblemState } from "./GhProblemState";
import { Markdown } from "./Markdown";
import { ChecksFact, isOpenPullRequest, prStateWord } from "./PullRequestFacts";
import { PullRequestChanges } from "./PullRequestChanges";
import { Segmented } from "./Segmented";
import { cn, MENU_ITEM, MENU_POPUP, MenuLabel, OUTLINE_BUTTON, PRIMARY_BUTTON } from "./ui";
import { usePopup } from "./usePopup";

type DetailTab = "overview" | "changes" | "checks";

export type PullRequestLayout = "page" | "panel";

const CONFLICTING = "CONFLICTING";
const REPOSITORY_FROM_URL = /github\.com\/[^/]+\/([^/]+)\/pull\//;

const GROUP = "rounded-[18px] bg-sheet px-4 shadow-lift-1 dark:shadow-[inset_0_1px_0_rgb(255_255_255/5%)]";
const GROUP_ROW = "flex min-h-14 items-center gap-4 py-2.5 [&+&]:border-t [&+&]:border-line-2";
const SECTION_TITLE = "mt-6 mb-3 text-[15px] font-semibold text-bright";

interface CheckLook {
  Icon: LucideIcon;
  word: string;
  iconClass: string;
  wordClass: string;
}

const CHECK_LOOKS: Record<string, CheckLook> = {
  pass: { Icon: Check, word: "Passed", iconClass: "text-good", wordClass: "text-soft" },
  fail: { Icon: X, word: "Failed", iconClass: "text-bad", wordClass: "text-bad" },
  cancel: { Icon: X, word: "Cancelled", iconClass: "text-dim", wordClass: "text-soft" },
  pending: { Icon: Circle, word: "Running", iconClass: "text-soft", wordClass: "text-soft" },
  skipping: { Icon: Circle, word: "Skipped", iconClass: "text-dim", wordClass: "text-dim" },
};

const REVIEW_WORDS: Record<string, { label: string; className: string }> = {
  APPROVED: { label: "Approved", className: "text-good" },
  CHANGES_REQUESTED: { label: "Asked for changes", className: "text-bad" },
  COMMENTED: { label: "Commented", className: "text-soft" },
  DISMISSED: { label: "Dismissed", className: "text-soft" },
};

function repositoryOf(url: string): string | null {
  return REPOSITORY_FROM_URL.exec(url)?.[1] ?? null;
}

function durationOf(check: PrCheck): string | null {
  const started = Date.parse(check.startedAt);
  const completed = Date.parse(check.completedAt);
  if (Number.isNaN(started) || Number.isNaN(completed) || completed < started) return null;
  const seconds = Math.round((completed - started) / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function ago(timestamp: string): string {
  const parsed = Date.parse(timestamp);
  return Number.isNaN(parsed) ? "" : elapsedSince(parsed, Date.now());
}

function latestReviews(detail: Detail) {
  const byAuthor = new Map<string, string>();
  [...detail.reviews]
    .sort((left, right) => Date.parse(left.submittedAt) - Date.parse(right.submittedAt))
    .forEach((review) => byAuthor.set(review.author.login, review.state));
  return [...byAuthor.entries()];
}

function totalOf(detail: Detail, key: "additions" | "deletions"): number {
  return detail.files.reduce((sum, file) => sum + file[key], 0);
}

function CheckRow({ check }: { check: PrCheck }) {
  const look = CHECK_LOOKS[check.bucket] ?? CHECK_LOOKS.pending;
  const duration = durationOf(check);
  const isDone = check.bucket === "pass" || check.bucket === "fail";
  return (
    <div className={cn(GROUP_ROW, "min-h-11.5 py-1.5")}>
      <look.Icon aria-hidden strokeWidth={2} className={cn("size-4.25 shrink-0", look.iconClass)} />
      <p title={check.workflow || undefined} className="min-w-0 flex-1 truncate font-semibold text-bright">
        {check.name}
      </p>
      <span className={cn("shrink-0", look.wordClass)}>
        {look.word}
        {isDone && duration ? ` in ${duration}` : ""}
      </span>
      {check.link && check.bucket === "fail" && (
        <button
          type="button"
          className={cn(OUTLINE_BUTTON, "h-7 px-3 text-[13px]")}
          onClick={() => void openUrl(check.link)}
        >
          Details
        </button>
      )}
    </div>
  );
}

function ChecksList({ projectId, number }: { projectId: string; number: number }) {
  const checks = useLoaded(`${projectId}:${number}:checks`, () => prApi.checks(projectId, number));
  const list = checks.data ?? [];
  if (checks.error) return <p className="text-bad-read">{checks.error}</p>;
  if (list.length === 0) return <p className="text-dim">{checks.isLoading ? "Loading checks…" : "No checks on this pull request"}</p>;
  return (
    <section aria-label="Checks" className={GROUP}>
      {list.map((check) => (
        <CheckRow key={`${check.workflow}:${check.name}`} check={check} />
      ))}
    </section>
  );
}

function OverviewTab({ detail }: { detail: Detail }) {
  const reviewers = latestReviews(detail);
  return (
    <>
      {detail.body ? (
        <Markdown source={detail.body} />
      ) : (
        <p className="text-dim">No description</p>
      )}
      {reviewers.length > 0 && (
        <>
          <h3 className={SECTION_TITLE}>Reviewers</h3>
          <div className={GROUP}>
            {reviewers.map(([login, state]) => {
              const word = REVIEW_WORDS[state] ?? REVIEW_WORDS.COMMENTED;
              return (
                <div key={login} className={GROUP_ROW}>
                  <span className="min-w-0 flex-1 truncate font-semibold text-bright">{login}</span>
                  <span className={cn("shrink-0", word.className)}>{word.label}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      {detail.comments.length > 0 && (
        <>
          <h3 className={SECTION_TITLE}>Comments</h3>
          <div className={GROUP}>
            {detail.comments.map((comment, index) => (
              <div key={index} className={cn(GROUP_ROW, "block py-3")}>
                <p className="flex items-baseline gap-2">
                  <span className="font-semibold text-bright">{comment.author.login}</span>
                  <span className="text-[13px] text-dim tabular-nums">{ago(comment.createdAt)}</span>
                </p>
                {comment.body && <Markdown source={comment.body} className="mt-1" />}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

interface MergeControlProps {
  detail: Detail;
  projectId: string;
  onMerged: () => void;
}

interface MergeConfirmProps extends MergeControlProps {
  method: MergeMethod;
  onClose: () => void;
}

function MergeConfirm({ detail, projectId, method, onMerged, onClose }: MergeConfirmProps) {
  const [isMerging, setIsMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function merge() {
    setIsMerging(true);
    setError(null);
    try {
      await prApi.merge(projectId, detail.number, method);
      onClose();
      onMerged();
    } catch (failure) {
      setError(String(failure).replace(/^gh: /, ""));
    } finally {
      setIsMerging(false);
    }
  }

  return (
    <Dialog
      title={`Merge #${detail.number} into ${detail.baseRefName}?`}
      description={detail.title}
      onClose={onClose}
      className="surface-sheet! max-w-110! rounded-sheet!"
    >
      <div className="px-5.5 pb-5.5 text-start">
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={OUTLINE_BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button type="button" autoFocus className={PRIMARY_BUTTON} disabled={isMerging} onClick={merge}>
            {isMerging ? "Merging…" : MERGE_METHOD_LABELS[method]}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function MergeControl({ detail, projectId, onMerged }: MergeControlProps) {
  const popup = usePopup();
  const [method, chooseMethod] = useMergeMethod();
  const [isConfirming, setIsConfirming] = useState(false);
  const hasConflicts = detail.mergeable === CONFLICTING;
  const isReady = !hasConflicts && !detail.isDraft && detail.checks.failed === 0 && detail.checks.pending === 0;
  const blockedReason = hasConflicts ? "Resolve the conflicts first" : detail.isDraft ? "Drafts can't be merged" : undefined;
  const look = isReady ? PRIMARY_BUTTON : OUTLINE_BUTTON;

  return (
    <div className="relative flex shrink-0 gap-0.5" ref={popup.rootRef}>
      <button
        type="button"
        disabled={hasConflicts || detail.isDraft}
        title={blockedReason ?? (isReady ? undefined : "Checks have not all passed")}
        className={cn(look, "rounded-s-2xl rounded-e-[5px] pe-3.25")}
        onClick={() => setIsConfirming(true)}
      >
        Merge
      </button>
      <button
        type="button"
        aria-label="How to merge"
        title="How to merge"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        className={cn(look, "rounded-s-[5px] rounded-e-2xl ps-2 pe-2.75")}
        onClick={popup.toggle}
      >
        <ChevronDown strokeWidth={2.2} />
      </button>
      {popup.isOpen && (
        <div role="menu" aria-label="How to merge" className={cn(MENU_POPUP, "absolute top-full right-0 z-50 mt-1.5 w-56")}>
          <MenuLabel>How to merge</MenuLabel>
          {MERGE_METHODS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              role="menuitemradio"
              aria-checked={candidate === method}
              className={MENU_ITEM}
              onClick={() => {
                chooseMethod(candidate);
                popup.close();
              }}
            >
              {MERGE_METHOD_LABELS[candidate]}
              <Check className={cn("ms-auto", candidate !== method && "invisible")} />
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => {
              popup.close();
              void openUrl(detail.url);
            }}
          >
            Open on GitHub
          </button>
        </div>
      )}
      {isConfirming && (
        <MergeConfirm
          detail={detail}
          projectId={projectId}
          method={method}
          onMerged={onMerged}
          onClose={() => setIsConfirming(false)}
        />
      )}
    </div>
  );
}

function StateBadge({ detail }: { detail: Detail }) {
  if (isOpenPullRequest(detail.state) && !detail.isDraft) return null;
  return <span className="shrink-0 text-soft">{prStateWord(detail.state, detail.isDraft, detail.reviewDecision)}</span>;
}

function Facts({ detail }: { detail: Detail }) {
  const repository = repositoryOf(detail.url);
  return (
    <div className="mt-0.5 mb-4 flex flex-wrap items-center gap-x-4.5 gap-y-1 text-soft">
      <span>
        {repository ? `${repository} ` : ""}#{detail.number}
      </span>
      <span>
        {detail.author.login} into {detail.baseRefName}
      </span>
      <ChecksFact checks={detail.checks} />
      <DiffStat added={totalOf(detail, "additions")} removed={totalOf(detail, "deletions")} className="text-xs" />
    </div>
  );
}

function tabsOf(detail: Detail) {
  const failed = detail.checks.failed;
  return [
    { value: "overview" as const, label: "Overview" },
    { value: "changes" as const, label: `Changes ${detail.files.length}` },
    { value: "checks" as const, label: failed > 0 ? `Checks, ${failed} failed` : "Checks" },
  ];
}

interface PullRequestDetailProps {
  projectId: string;
  number: number;
  layout?: PullRequestLayout;
  onChanged?: () => void;
}

function DetailHeading({ detail, layout }: { detail: Detail; layout: PullRequestLayout }) {
  if (layout === "panel") {
    return (
      <h3 className="min-w-0 flex-1 pt-1 text-base leading-[23px] font-semibold text-pretty text-bright">
        {detail.title}
      </h3>
    );
  }
  return (
    <h2 className="min-w-0 flex-1 text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-pretty text-bright">
      {detail.title}
    </h2>
  );
}

export function PullRequestDetail({ projectId, number, layout = "page", onChanged }: PullRequestDetailProps) {
  const pr = usePr(projectId, number);
  const [tab, setTab] = useState<DetailTab>("overview");
  const problem = pr.error ? ghProblemOf(pr.error) : null;

  function merged() {
    pr.refresh();
    onChanged?.();
  }

  if (problem) return <GhProblemState problem={problem} onRetry={pr.refresh} />;
  if (pr.error) return <p className="m-auto px-6 text-bad-read">{pr.error}</p>;
  if (!pr.data) return <p className="m-auto text-dim">Loading the pull request…</p>;
  const detail = pr.data;
  const isPanel = layout === "panel";
  return (
    <article
      aria-label={`Pull request #${detail.number}`}
      className={cn("min-h-0 flex-1 overflow-y-auto", isPanel ? "px-4 pt-1.5 pb-6" : "px-5 pt-3 pb-12")}
    >
      <div className={cn(!isPanel && "mx-auto max-w-190")}>
        <div className={cn("flex gap-3", isPanel ? "items-start" : "mt-3 mb-1 min-h-9 items-center gap-2.5")}>
          <DetailHeading detail={detail} layout={layout} />
          <StateBadge detail={detail} />
          {isOpenPullRequest(detail.state) && (
            <MergeControl detail={detail} projectId={projectId} onMerged={merged} />
          )}
        </div>
        {isPanel && <div className="h-1.5" />}
        <Facts detail={detail} />
        {detail.mergeable === CONFLICTING && (
          <p className="-mt-1.5 mb-4 text-bad-read">
            This branch conflicts with {detail.baseRefName}. Resolve that before merging.
          </p>
        )}
        <div className="mb-4.5">
          <Segmented label="Pull request section" options={tabsOf(detail)} value={tab} onChange={setTab} />
        </div>
        {tab === "overview" && <OverviewTab detail={detail} />}
        {tab === "changes" && <PullRequestChanges projectId={projectId} number={detail.number} files={detail.files} />}
        {tab === "checks" && <ChecksList projectId={projectId} number={detail.number} />}
      </div>
    </article>
  );
}
