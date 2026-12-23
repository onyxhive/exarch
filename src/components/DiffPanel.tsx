import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCw } from "lucide-react";
import { parseUnifiedDiff } from "../diffText";
import { gitApi } from "../gitApi";
import type { DiffFile, SessionWorktree, Task } from "../types";
import { useLoaded } from "../useLoaded";
import { DiffFileCard } from "./DiffFileCard";
import { DiffStat, totalOf } from "./DiffStat";
import { cn, FOCUS_RING, ICON_BUTTON } from "./ui";

interface OpenWorktree {
  chatId: string;
  worktree: SessionWorktree;
  revision: string;
}

const PANEL_HEAD = "flex min-h-10 shrink-0 items-center gap-2.5 px-4 pt-0.5 pb-2.5";

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="m-auto px-4 py-6 text-center text-dim">
      <p className="font-semibold text-text">{title}</p>
      <p className="mt-0.5">{detail}</p>
    </div>
  );
}

function ChangeTotals({ files }: { files: DiffFile[] }) {
  return (
    <>
      <span className="shrink-0 font-semibold text-bright">{countLabel(files.length, "file")}</span>
      <DiffStat added={totalOf(files, "added")} removed={totalOf(files, "removed")} className="shrink-0 text-xs" />
    </>
  );
}

function RefreshButton({ onRefresh }: { onRefresh: () => void }) {
  return (
    <button type="button" className={ICON_BUTTON} aria-label="Refresh changes" title="Refresh" onClick={onRefresh}>
      <RotateCw />
    </button>
  );
}

function WorktreeChanges({ open, onBack, onRefresh }: { open: OpenWorktree; onBack: (() => void) | null; onRefresh: () => void }) {
  const { chatId, worktree, revision } = open;
  const loaded = useLoaded(`${chatId}:${worktree.path}:${revision}`, () =>
    gitApi.sessionWorktreeDiff(chatId, worktree.path, null),
  );
  const text = loaded.data?.text ?? "";
  const diffs = useMemo(() => parseUnifiedDiff(text), [text]);
  const { files } = worktree;

  return (
    <>
      <div className={PANEL_HEAD}>
        {onBack && (
          <button
            type="button"
            className={cn(ICON_BUTTON, "-ms-2")}
            aria-label="Back to worktrees"
            title="Back to worktrees"
            onClick={onBack}
          >
            <ChevronLeft />
          </button>
        )}
        <ChangeTotals files={files} />
        <span title={worktree.path} className="min-w-0 truncate text-soft">
          {onBack ? worktree.name : (worktree.branch ?? "detached")}
        </span>
        <span className="min-w-0 flex-1" />
        <RefreshButton onRefresh={onRefresh} />
      </div>
      {files.length === 0 && <EmptyState title="No changes yet" detail="Edits from this chat show up here." />}
      {files.length > 0 && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {loaded.data?.isTruncated && <p className="px-1 pb-2 text-xs text-dim">The diff is too large and was cut short.</p>}
          {loaded.error && <p className="px-1 pb-2 text-xs text-bad-read">{loaded.error}</p>}
          {files.map((file) => (
            <DiffFileCard
              key={file.path}
              path={file.path}
              added={file.added}
              removed={file.removed}
              diff={diffs.find((diff) => diff.path === file.path) ?? null}
              isLoading={loaded.isLoading}
            />
          ))}
        </div>
      )}
    </>
  );
}

function WorktreeList({ worktrees, onOpen }: { worktrees: SessionWorktree[]; onOpen: (path: string) => void }) {
  return (
    <ul className="flex flex-col px-2 pb-2">
      {worktrees.map((worktree) => (
        <li key={worktree.path}>
          <button
            type="button"
            title={worktree.path}
            onClick={() => onOpen(worktree.path)}
            className={cn(
              "group flex h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-left",
              "transition-colors duration-150 hover:bg-hover",
              FOCUS_RING,
            )}
          >
            <span className="min-w-0 truncate font-medium text-bright">{worktree.name}</span>
            <span className="min-w-0 flex-1 truncate text-soft">{worktree.branch ?? "detached"}</span>
            {worktree.isChatRoot && <span className="shrink-0 text-dim">current</span>}
            {worktree.files.length === 0 ? (
              <span className="shrink-0 text-dim">Clean</span>
            ) : (
              <DiffStat
                added={totalOf(worktree.files, "added")}
                removed={totalOf(worktree.files, "removed")}
                className="shrink-0 text-xs"
              />
            )}
            <ChevronRight aria-hidden className="size-4 shrink-0 text-dim group-hover:text-bright" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function openedWorktree(worktrees: SessionWorktree[], openPath: string | null): SessionWorktree | null {
  if (worktrees.length === 1) return worktrees[0];
  return worktrees.find((worktree) => worktree.path === openPath) ?? null;
}

export function DiffPanel({ task }: { task: Task }) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const revision = `${task.status}:${refreshCount}`;
  const loaded = useLoaded(`${task.id}:${revision}`, () => gitApi.sessionWorktrees(task.id));
  const worktrees = loaded.data ?? [];
  const opened = openedWorktree(worktrees, openPath);
  const refresh = () => setRefreshCount((count) => count + 1);

  if (loaded.error) return <EmptyState title="Could not load the changes" detail={loaded.error} />;
  if (worktrees.length === 0) {
    if (loaded.isLoading) return <p className="m-auto text-dim">Loading the changes…</p>;
    return <EmptyState title="No changes yet" detail="Edits from this chat show up here." />;
  }
  if (opened) {
    return (
      <WorktreeChanges
        key={opened.path}
        open={{ chatId: task.id, worktree: opened, revision }}
        onBack={worktrees.length > 1 ? () => setOpenPath(null) : null}
        onRefresh={refresh}
      />
    );
  }
  return (
    <>
      <div className={PANEL_HEAD}>
        <span className="font-semibold text-bright">{countLabel(worktrees.length, "worktree")}</span>
        <span className="min-w-0 flex-1" />
        <RefreshButton onRefresh={refresh} />
      </div>
      <WorktreeList worktrees={worktrees} onOpen={setOpenPath} />
    </>
  );
}
