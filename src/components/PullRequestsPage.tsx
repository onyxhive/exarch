import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ChevronLeft } from "lucide-react";
import { ghProblemOf, prApi, PRS_UPDATED } from "../gitApi";
import { elapsedSince } from "../tasks";
import type { PrAuthorFilter, Project, PullRequest } from "../types";
import { useLoaded } from "../useLoaded";
import { GhProblemState } from "./GhProblemState";
import { ChecksFact, isOpenPullRequest, ProjectMark, prStateWord } from "./PullRequestFacts";
import { PullRequestDetail } from "./PullRequestDetail";
import { Segmented } from "./Segmented";
import { cn, FOCUS_RING } from "./ui";

type ListState = "open" | "merged" | "closed";

const DEFAULT_AUTHOR: PrAuthorFilter = "everyone";

const AUTHOR_OPTIONS = [
  { value: "everyone" as const, label: "Everyone" },
  { value: "mine" as const, label: "Mine" },
  { value: "review-requested" as const, label: "To review" },
];

const EMPTY_DETAIL: Record<PrAuthorFilter, string> = {
  everyone: "Pull requests from this workspace show up here.",
  mine: "Pull requests you open show up here.",
  "review-requested": "No one is waiting for your review.",
};

interface ProjectPullRequest extends PullRequest {
  projectId: string;
}

export interface PullRequestSelection {
  projectId: string;
  number: number;
}

interface ListFilter {
  state: ListState;
  author: PrAuthorFilter;
}

export function prAuthorFilterFrom(saved: string | undefined): PrAuthorFilter {
  return AUTHOR_OPTIONS.find((option) => option.value === saved)?.value ?? DEFAULT_AUTHOR;
}

async function listAcross(projects: Project[], { state, author }: ListFilter): Promise<ProjectPullRequest[]> {
  const results = await Promise.allSettled(
    projects.map(async (project) =>
      (await prApi.list(project.id, state, author)).map((pr) => ({ ...pr, projectId: project.id })),
    ),
  );
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  const ghFailure = failures.find((reason) => ghProblemOf(reason) !== null);
  if (ghFailure !== undefined) throw ghFailure;
  if (failures.length === results.length && failures.length > 0) throw failures[0];
  return results
    .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

function useWorkspacePullRequests(projects: Project[], filter: ListFilter) {
  const projectIds = projects.map((project) => project.id).join(",");
  const key = projects.length === 0 ? null : `${projectIds}:${filter.state}:${filter.author}`;
  const loaded = useLoaded(key, () => listAcross(projects, filter));
  const { refresh } = loaded;

  useEffect(() => {
    const unlisten = listen(PRS_UPDATED, refresh);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, [refresh]);

  return loaded;
}

function stateOptions(state: ListState, openCount: number | null) {
  return [
    { value: "open" as const, label: state === "open" && openCount !== null ? `Open ${openCount}` : "Open" },
    { value: "merged" as const, label: "Merged" },
    { value: "closed" as const, label: "Closed" },
  ];
}

interface PullRequestRowProps {
  pr: ProjectPullRequest;
  projectName: string;
  author: PrAuthorFilter;
  onSelect: () => void;
}

function reviewWordOf(pr: ProjectPullRequest, author: PrAuthorFilter): string {
  if (author === "review-requested" && isOpenPullRequest(pr.state)) return "Waits for your review";
  return prStateWord(pr.state, pr.isDraft, pr.reviewDecision);
}

function PullRequestRow({ pr, projectName, author, onSelect }: PullRequestRowProps) {
  const isForMe = author === "review-requested" && isOpenPullRequest(pr.state);
  const byline = author === "mine" ? "yours" : pr.author.login;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-[14px] px-3 py-2.5 text-left",
          "transition-colors duration-150 hover:bg-hover",
          FOCUS_RING,
        )}
      >
        <ProjectMark name={projectName} />
        <span className="grid min-w-0 flex-1 gap-px">
          <span className="truncate font-semibold text-bright">{pr.title}</span>
          <span className="truncate text-[13px] text-soft">
            {projectName} #{pr.number}, {byline}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-3 text-[13px] text-soft">
          <span className={cn(isForMe && "font-semibold text-bright")}>{reviewWordOf(pr, author)}</span>
          {isOpenPullRequest(pr.state) && <ChecksFact checks={pr.checks} />}
          <time className="w-7.5 text-right text-dim tabular-nums" dateTime={pr.updatedAt}>
            {elapsedSince(Date.parse(pr.updatedAt), Date.now())}
          </time>
        </span>
      </button>
    </li>
  );
}

function BackToList({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex h-10 shrink-0 items-center px-3">
      <button
        type="button"
        onClick={onBack}
        className={cn(
          "flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full ps-1.5 pe-3 text-sm font-medium text-soft",
          "transition-colors duration-150 hover:bg-press hover:text-bright [&_svg]:size-4",
          FOCUS_RING,
        )}
      >
        <ChevronLeft aria-hidden />
        All pull requests
      </button>
    </div>
  );
}

interface PullRequestsPageProps {
  projects: Project[];
  initialSelection: PullRequestSelection | null;
  author: PrAuthorFilter;
  onAuthorChange: (author: PrAuthorFilter) => void;
}

export function PullRequestsPage({ projects, initialSelection, author, onAuthorChange }: PullRequestsPageProps) {
  const [state, setState] = useState<ListState>("open");
  const [selection, setSelection] = useState(initialSelection);
  const pullRequests = useWorkspacePullRequests(projects, { state, author });
  const problem = pullRequests.error ? ghProblemOf(pullRequests.error) : null;
  const list = pullRequests.data ?? [];

  function projectName(projectId: string): string {
    return projects.find((project) => project.id === projectId)?.name ?? "removed project";
  }

  if (problem) {
    return (
      <GhProblemState problem={problem} onRetry={pullRequests.refresh} className="flex-1 justify-center pb-[12vh]" />
    );
  }

  if (selection) {
    return (
      <div className="flex min-h-0 flex-1 flex-col text-[13.5px] leading-[19px]">
        <BackToList onBack={() => setSelection(null)} />
        <PullRequestDetail
          key={`${selection.projectId}:${selection.number}`}
          projectId={selection.projectId}
          number={selection.number}
          onChanged={pullRequests.refresh}
        />
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-12 text-[13.5px] leading-[19px]">
      <div className="mx-auto max-w-230">
        <div className="mb-4.5 flex flex-wrap items-center gap-2.5">
          <Segmented
            label="Pull request state"
            options={stateOptions(state, pullRequests.data ? list.length : null)}
            value={state}
            onChange={setState}
          />
          <span className="flex-1" />
          <Segmented label="Whose pull requests" options={AUTHOR_OPTIONS} value={author} onChange={onAuthorChange} />
        </div>
        {pullRequests.error && <p className="py-20 text-center text-bad-read">{pullRequests.error}</p>}
        {!pullRequests.error && list.length === 0 && (
          <div className="px-4 pt-20 text-center text-dim">
            {pullRequests.isLoading ? (
              <p>Loading pull requests…</p>
            ) : (
              <>
                <p className="font-semibold text-text">Nothing here</p>
                <p className="mt-0.5">{EMPTY_DETAIL[author]}</p>
              </>
            )}
          </div>
        )}
        {list.length > 0 && (
          <ul className="-mx-3">
            {list.map((pr) => (
              <PullRequestRow
                key={`${pr.projectId}:${pr.number}`}
                pr={pr}
                projectName={projectName(pr.projectId)}
                author={author}
                onSelect={() => setSelection({ projectId: pr.projectId, number: pr.number })}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
