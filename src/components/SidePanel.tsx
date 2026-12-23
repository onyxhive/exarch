import { useState } from "react";
import { ChevronLeft, Maximize2, Minimize2 } from "lucide-react";
import type { Task } from "../types";
import type { SidePanelView, Workbench } from "../useWorkbench";
import { CreatePrDialog } from "./CreatePrDialog";
import { DiffPanel } from "./DiffPanel";
import { FilesPanel } from "./FilesPanel";
import { PullRequestDetail } from "./PullRequestDetail";
import { cn, FOCUS_RING, ICON_BUTTON, PRIMARY_BUTTON } from "./ui";

const VIEW_TITLES: Record<SidePanelView, string> = {
  files: "Files",
  changes: "Changes",
  pr: "Pull request",
};

const PANEL_TITLE = "truncate px-1.5 text-sm font-semibold text-bright";

const BACK_LINK = cn(
  "flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full ps-1.5 pe-3 text-sm font-medium text-soft",
  "transition-colors duration-150 hover:bg-press hover:text-bright [&_svg]:size-4",
  FOCUS_RING,
);

interface SidePanelProps {
  workbench: Workbench;
  task: Task;
  preferredEditor: string | undefined;
  onError: (message: string) => void;
}

function PanelHeading({ workbench }: { workbench: Workbench }) {
  const { sidePanelView, selectSidePanelView } = workbench;
  if (sidePanelView === "files") return <h2 className={PANEL_TITLE}>Files</h2>;
  return (
    <>
      <button type="button" className={BACK_LINK} onClick={() => selectSidePanelView("files")}>
        <ChevronLeft aria-hidden />
        Files
      </button>
      <span aria-hidden className="text-[15px] text-ghost">
        /
      </span>
      <h2 className={PANEL_TITLE}>{VIEW_TITLES[sidePanelView]}</h2>
    </>
  );
}

function NoPullRequest({ task }: { task: Task }) {
  const [isCreating, setIsCreating] = useState(false);
  return (
    <>
      <div className="m-auto flex flex-col items-center px-4 py-6 text-center text-dim">
        <p className="font-semibold text-text">No pull request yet</p>
        <p className="mt-0.5">Open one when the work is ready.</p>
        <button type="button" className={cn(PRIMARY_BUTTON, "mt-3.5")} onClick={() => setIsCreating(true)}>
          Open a pull request
        </button>
      </div>
      {isCreating && (
        <CreatePrDialog
          target={{ chat: task.id }}
          initialTitle={task.title}
          branch={task.branch}
          onClose={() => setIsCreating(false)}
        />
      )}
    </>
  );
}

function PanelBody({ task, preferredEditor, onError, view }: Omit<SidePanelProps, "workbench"> & { view: SidePanelView }) {
  if (view === "changes") return <DiffPanel key={task.id} task={task} />;
  if (view === "pr") {
    if (!task.pr) return <NoPullRequest task={task} />;
    return (
      <PullRequestDetail
        key={`${task.id}:${task.pr.number}`}
        layout="panel"
        projectId={task.projectId}
        number={task.pr.number}
      />
    );
  }
  return <FilesPanel key={task.id} task={task} preferredEditor={preferredEditor} onError={onError} />;
}

export function SidePanel({ workbench, ...body }: SidePanelProps) {
  const { isSidePanelFull, toggleSidePanelFull } = workbench;
  const sizeLabel = isSidePanelFull ? "Smaller" : "Full width";
  return (
    <aside
      aria-label="Side panel"
      className={cn(
        "flex h-full min-w-0 flex-col overflow-hidden bg-main text-[13.5px] leading-[19px]",
        isSidePanelFull ? "flex-1" : "w-(--diff-panel-width) shrink-0 border-l border-line",
      )}
    >
      {isSidePanelFull && <h1 className="sr-only">{body.task.title}</h1>}
      <header
        data-tauri-drag-region
        className={cn("flex h-(--topbar-height) shrink-0 items-center gap-1 ps-2.5", isSidePanelFull ? "pe-3" : "pe-28")}
      >
        <PanelHeading workbench={workbench} />
        <span data-tauri-drag-region className="h-full min-w-0 flex-1" />
        <button
          type="button"
          aria-label={sizeLabel}
          title={sizeLabel}
          className={cn(ICON_BUTTON, "size-9 bg-cap shadow-cap hover:bg-cap")}
          onClick={toggleSidePanelFull}
        >
          {isSidePanelFull ? <Minimize2 /> : <Maximize2 />}
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        <PanelBody {...body} view={workbench.sidePanelView} />
      </div>
    </aside>
  );
}
