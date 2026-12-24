import { useState } from "react";
import { createPortal } from "react-dom";
import type { GitTarget } from "../gitApi";
import { isOnThisMac } from "../machines";
import type { GitStatus, Task } from "../types";
import type { Loaded } from "../useLoaded";
import type { SidePanelView } from "../useWorkbench";
import { BranchRow } from "./BranchRow";
import { ChangesRow, CommitRow, OpenPullRequestRow, PullRequestRow } from "./CommitRows";
import { CreatePrDialog } from "./CreatePrDialog";
import { DETAILS_SECTION } from "./detailsStyles";
import { cn } from "./ui";

interface ThreadDetailsProps {
  task: Task;
  status: Loaded<GitStatus>;
  onOpenSidePanel: (view: SidePanelView) => void;
}

export function ThreadDetails({ task, status, onOpenSidePanel }: ThreadDetailsProps) {
  const target: GitTarget = { chat: task.id };
  const [isCreatingPr, setIsCreatingPr] = useState(false);
  const { refresh } = status;
  const { pr } = task;
  const hasLocalGitTools = isOnThisMac();

  return (
    <aside
      aria-label="Details"
      className={cn(
        "absolute top-full right-4 z-20 mt-0.5 w-68 origin-top-right rounded-sheet bg-sheet text-text",
        "shadow-lift-2 dark:shadow-lift-1 [-webkit-app-region:no-drag]",
        "transition-[opacity,scale] duration-190 ease-fluid starting:scale-97 starting:opacity-0",
        "motion-reduce:transition-none",
      )}
    >
      <section aria-label="Source control" className={DETAILS_SECTION}>
        {hasLocalGitTools && (
          <BranchRow target={target} branch={status.data?.branch ?? task.branch} onChanged={refresh} />
        )}
        <CommitRow
          target={target}
          status={status.data}
          hasOpenPr={pr?.state === "OPEN"}
          onStatusChanged={refresh}
          onCreatePr={() => setIsCreatingPr(true)}
        />
        {hasLocalGitTools && <ChangesRow status={status.data} onOpen={() => onOpenSidePanel("changes")} />}
        {pr && hasLocalGitTools && <PullRequestRow pr={pr} onOpen={() => onOpenSidePanel("pr")} />}
        {!pr && <OpenPullRequestRow onOpen={() => setIsCreatingPr(true)} />}
      </section>
      {isCreatingPr &&
        createPortal(
          <CreatePrDialog target={target} initialTitle={task.title} onClose={() => setIsCreatingPr(false)} />,
          document.body,
        )}
    </aside>
  );
}
