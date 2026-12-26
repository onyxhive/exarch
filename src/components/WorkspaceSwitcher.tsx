import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronDown, Ellipsis, Plus } from "lucide-react";
import { imageSourceOf } from "../imageAttachments";
import type { Tag, Task, Workspace } from "../types";
import { activeMachine } from "../machines";
import { isWaiting } from "../status";
import { MachinesAndWorkspaces } from "./MachinePicker";
import { NameField } from "./NameField";
import { LiveMark } from "./SidebarMarks";
import { cn, FOCUS_RING, ICON_BUTTON } from "./ui";
import { useDismiss } from "./useDismiss";
import { useWorkspaceDrag } from "./useWorkspaceDrag";
import { NAV_ITEM, WORKSPACE_ROW } from "./workspaceMenu";
import { WorkspaceSettingsDialog, type WorkspaceSettingsActions } from "./WorkspaceSettingsDialog";

export interface WorkspaceActions extends WorkspaceSettingsActions {
  onSelect: (workspaceId: string) => void;
  onCreate: (name: string) => void;
  onReorder: (workspaceIds: string[]) => void;
  onAddProject: () => void;
}

interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  current: Workspace;
  tags: Tag[];
  tasks: Task[];
  unreadTaskIds: ReadonlySet<string>;
  actions: WorkspaceActions;
}

type Editing = { kind: "none" } | { kind: "create" } | { kind: "rename"; workspaceId: string };

const NOT_EDITING: Editing = { kind: "none" };

const DROP_INDICATOR = "pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-call";

const TREE_BRANCH = cn(
  "relative before:pointer-events-none before:absolute before:-top-1 before:-left-3.5 before:h-5.5 before:w-3",
  "before:rounded-bl-[9px] before:border-b-[1.5px] before:border-l-[1.5px] before:border-ghost",
  "not-last:before:top-[9px] not-last:before:h-[9px] not-last:after:pointer-events-none not-last:after:absolute",
  "not-last:after:-top-1 not-last:after:bottom-1 not-last:after:-left-3.5 not-last:after:border-l-[1.5px]",
  "not-last:after:border-ghost",
);

const UNREAD_DOT = cn(
  "absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-call shadow-[0_0_0_2px_var(--pop)]",
  "group-hover/row:shadow-[0_0_0_2px_var(--pop-on)] group-focus-visible/row:shadow-[0_0_0_2px_var(--pop-on)]",
  "group-aria-[current=true]/row:shadow-[0_0_0_2px_var(--pop-on)]",
);

function tasksIn(workspace: Workspace, tasks: Task[]): Task[] {
  const projectIds = new Set(workspace.projects.map((project) => project.id));
  return tasks.filter((task) => projectIds.has(task.projectId));
}

function WorkspaceTile({ workspace }: { workspace: Workspace }) {
  if (workspace.logo) {
    return (
      <img
        aria-hidden="true"
        alt=""
        draggable={false}
        src={imageSourceOf(workspace.logo)}
        className="size-5.5 shrink-0 rounded-[7px] object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-5.5 shrink-0 place-items-center rounded-[7px] bg-control text-xs leading-none font-bold text-bright",
        "uppercase group-hover/workspace:bg-control-on group-aria-[current=true]/row:bg-control-on",
      )}
    >
      {workspace.name.charAt(0)}
    </span>
  );
}

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const { workspaces, current, tags, tasks, unreadTaskIds, actions } = props;
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>(NOT_EDITING);
  const [settingsWorkspaceId, setSettingsWorkspaceId] = useState<string | null>(null);
  const settingsWorkspace = workspaces.find((workspace) => workspace.id === settingsWorkspaceId) ?? null;
  const rootRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { onSelect } = actions;
  const remoteMachine = activeMachine();
  const drag = useWorkspaceDrag({
    workspaceIds: workspaces.map((workspace) => workspace.id),
    onReorder: actions.onReorder,
  });

  const closeWithoutFocus = useCallback(() => {
    setIsOpen(false);
    setEditing(NOT_EDITING);
  }, []);

  const close = useCallback(() => {
    closeWithoutFocus();
    triggerRef.current?.focus({ preventScroll: true });
  }, [closeWithoutFocus]);

  useDismiss(rootRef, isOpen, close);

  useEffect(() => {
    if (!isOpen) return;
    popupRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    function selectByShortcut(event: KeyboardEvent) {
      if (!event.metaKey) return;
      const workspace = workspaces[Number(event.key) - 1];
      if (!workspace) return;
      event.preventDefault();
      onSelect(workspace.id);
    }
    window.addEventListener("keydown", selectByShortcut);
    return () => window.removeEventListener("keydown", selectByShortcut);
  }, [workspaces, onSelect]);

  function choose(workspaceId: string) {
    onSelect(workspaceId);
    close();
  }

  function openSettings(workspaceId: string) {
    setSettingsWorkspaceId(workspaceId);
    closeWithoutFocus();
  }

  function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[${NAV_ITEM}]`));
    if (items.length === 0) return;
    event.preventDefault();
    const isDown = event.key === "ArrowDown";
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (isDown ? 0 : items.length - 1) : (at + (isDown ? 1 : items.length - 1)) % items.length;
    items[next].focus();
  }

  function renderWorkspaceRow(workspace: Workspace) {
    if (editing.kind === "rename" && editing.workspaceId === workspace.id) {
      return (
        <div className={WORKSPACE_ROW}>
          <WorkspaceTile workspace={workspace} />
          <NameField
            initialValue={workspace.name}
            label="Workspace name"
            onCommit={(name) => {
              actions.onRename(workspace.id, name);
              setEditing(NOT_EDITING);
            }}
            onCancel={() => setEditing(NOT_EDITING)}
          />
        </div>
      );
    }
    const workspaceTasks = tasksIn(workspace, tasks);
    const waitingTasks = workspaceTasks.filter((task) => isWaiting(task.status));
    const isRunning = workspaceTasks.some((task) => task.status === "running");
    const isUnread = waitingTasks.some((task) => unreadTaskIds.has(task.id));
    return (
      <div
        {...drag.sourceProps(workspace.id)}
        className={cn("group/workspace relative", drag.draggedId === workspace.id && "opacity-50")}
      >
        <button
          type="button"
          {...{ [NAV_ITEM]: "" }}
          aria-current={workspace.id === current.id}
          className={cn(WORKSPACE_ROW, "group/row")}
          onClick={() => choose(workspace.id)}
          onDoubleClick={() => setEditing({ kind: "rename", workspaceId: workspace.id })}
        >
          <span className="relative shrink-0">
            <WorkspaceTile workspace={workspace} />
            {isUnread && <span aria-hidden="true" className={UNREAD_DOT} />}
          </span>
          <span className="truncate">{workspace.name}</span>
          {isUnread && <span className="sr-only">Unread</span>}
          {isRunning && <span className="sr-only">Running</span>}
          <span
            className={cn(
              "ms-auto flex shrink-0 items-center gap-2 text-[13px] font-normal text-soft",
              "group-hover/workspace:invisible group-has-[[data-workspace-settings]:focus-visible]/workspace:invisible",
            )}
          >
            {isRunning && <LiveMark />}
            {waitingTasks.length > 0 && `${waitingTasks.length} waiting`}
          </span>
        </button>
        <span className="absolute inset-y-0 end-1 flex items-center">
          <button
            type="button"
            {...{ [NAV_ITEM]: "" }}
            data-workspace-settings=""
            className={cn(ICON_BUTTON, "size-7 opacity-0 group-hover/workspace:opacity-100 focus-visible:opacity-100")}
            aria-label={`${workspace.name} settings`}
            title="Workspace settings"
            onClick={() => openSettings(workspace.id)}
          >
            <Ellipsis />
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className="relative min-w-0" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
        aria-label={remoteMachine ? `Workspace: ${remoteMachine.name} / ${current.name}` : `Workspace: ${current.name}`}
        className={cn(
          "ms-0.5 flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full ps-2 pe-1.5",
          "text-[15.5px] font-bold tracking-[-0.022em] text-bright transition-colors duration-150",
          "hover:bg-press aria-expanded:bg-press",
          FOCUS_RING,
        )}
      >
        {remoteMachine && <span className="shrink-0 font-medium text-soft">{remoteMachine.name} /</span>}
        <span className="truncate">{current.name}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-soft" />
      </button>
      {isOpen && (
        <div
          ref={popupRef}
          role="dialog"
          aria-label="Machines and workspaces"
          onKeyDown={moveFocus}
          className={cn(
            "surface-pop fixed top-[calc(var(--topbar-height)-0.25rem)] left-(--workspace-titlebar-content-left) z-50",
            "max-h-[calc(100dvh-2.5rem)] w-[318px] origin-top-left overflow-auto overscroll-contain rounded-sidebar p-[7px]",
            "text-[13.5px] text-text transition-[opacity,scale] duration-150 ease-fluid",
            "starting:scale-[.96] starting:opacity-0",
          )}
        >
          <MachinesAndWorkspaces
            onSwitched={closeWithoutFocus}
            workspaceTree={
              <ul className="relative ps-8">
                {workspaces.map((workspace, index) => (
                  <li key={workspace.id} className={TREE_BRANCH} {...drag.targetProps(index)}>
                    {drag.indicatorAt(index) === "before" && (
                      <span aria-hidden="true" className={cn(DROP_INDICATOR, "-top-px")} />
                    )}
                    {renderWorkspaceRow(workspace)}
                    {drag.indicatorAt(index) === "after" && (
                      <span aria-hidden="true" className={cn(DROP_INDICATOR, "-bottom-px")} />
                    )}
                  </li>
                ))}
              </ul>
            }
            newWorkspace={
              editing.kind === "create" ? (
                <div className={WORKSPACE_ROW}>
                  <Plus strokeWidth={1.8} />
                  <NameField
                    initialValue=""
                    label="New workspace name"
                    onCommit={(name) => {
                      actions.onCreate(name);
                      setEditing(NOT_EDITING);
                    }}
                    onCancel={() => setEditing(NOT_EDITING)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  {...{ [NAV_ITEM]: "" }}
                  className={WORKSPACE_ROW}
                  onClick={() => setEditing({ kind: "create" })}
                >
                  <Plus strokeWidth={1.8} />
                  New workspace
                </button>
              )
            }
          />
        </div>
      )}
      {settingsWorkspace && (
        <WorkspaceSettingsDialog
          key={settingsWorkspace.id}
          workspace={settingsWorkspace}
          tags={tags}
          actions={actions}
          onClose={() => setSettingsWorkspaceId(null)}
        />
      )}
    </div>
  );
}
