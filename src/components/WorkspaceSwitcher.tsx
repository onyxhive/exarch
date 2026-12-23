import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Ellipsis, FolderPlus, Pencil, Plus } from "lucide-react";
import type { Tag, Task, Workspace } from "../types";
import { isWaiting } from "../status";
import { NameField } from "./NameField";
import { TagChip } from "./TagChip";
import { cn, FOCUS_RING, ICON_BUTTON, Kbd, MENU_ITEM, MENU_POPUP, MenuLabel, MenuSeparator } from "./ui";
import { useDismiss } from "./useDismiss";
import { useWorkspaceDrag } from "./useWorkspaceDrag";
import { WorkspaceMark } from "./WorkspaceMark";
import { WorkspaceProjectRow } from "./WorkspaceProjectRow";
import { WorkspaceSettingsDialog, type WorkspaceSettingsActions } from "./WorkspaceSettingsDialog";

export interface WorkspaceActions extends WorkspaceSettingsActions {
  onSelect: (workspaceId: string) => void;
  onCreate: (name: string) => void;
  onReorder: (workspaceIds: string[]) => void;
  onAddProject: () => void;
  onRemoveProject: (projectId: string) => void;
}

interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  current: Workspace;
  tags: Tag[];
  tasks: Task[];
  actions: WorkspaceActions;
}

type Editing = { kind: "none" } | { kind: "create" } | { kind: "rename"; workspaceId: string };

const NOT_EDITING: Editing = { kind: "none" };

const DROP_INDICATOR = "pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-call";

function describeWorkspace(workspace: Workspace, tasks: Task[]): string {
  const projectIds = new Set(workspace.projects.map((project) => project.id));
  const workspaceTasks = tasks.filter((task) => projectIds.has(task.projectId));
  const running = workspaceTasks.filter((task) => task.status === "running").length;
  const waiting = workspaceTasks.filter((task) => isWaiting(task.status)).length;
  const projectCount = `${workspace.projects.length} project${workspace.projects.length === 1 ? "" : "s"}`;
  const activity = waiting > 0 ? `${waiting} waiting` : running > 0 ? `${running} running` : "idle";
  return `${projectCount}, ${activity}`;
}

export function WorkspaceSwitcher({ workspaces, current, tags, tasks, actions }: WorkspaceSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>(NOT_EDITING);
  const [settingsWorkspaceId, setSettingsWorkspaceId] = useState<string | null>(null);
  const settingsWorkspace = workspaces.find((workspace) => workspace.id === settingsWorkspaceId) ?? null;
  const rootRef = useRef<HTMLDivElement>(null);
  const { onSelect } = actions;
  const drag = useWorkspaceDrag({
    workspaceIds: workspaces.map((workspace) => workspace.id),
    onReorder: actions.onReorder,
  });

  const close = useCallback(() => {
    setIsOpen(false);
    setEditing(NOT_EDITING);
  }, []);

  useDismiss(rootRef, isOpen, close);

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
    close();
  }

  function addProject() {
    actions.onAddProject();
    close();
  }

  function renderWorkspaceRow(workspace: Workspace, index: number) {
    const isCurrent = workspace.id === current.id;
    if (editing.kind === "rename" && editing.workspaceId === workspace.id) {
      return (
        <div className={MENU_ITEM}>
          <WorkspaceMark workspace={workspace} />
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
    return (
      <div
        {...drag.sourceProps(workspace.id)}
        className={cn("group/workspace relative", drag.draggedId === workspace.id && "opacity-50")}
      >
        <button
          type="button"
          aria-current={isCurrent || undefined}
          className={cn(MENU_ITEM, "py-1.5")}
          onClick={() => choose(workspace.id)}
          onDoubleClick={() => setEditing({ kind: "rename", workspaceId: workspace.id })}
        >
          <WorkspaceMark workspace={workspace} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate font-medium">{workspace.name}</span>
              {workspace.tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} />
              ))}
            </span>
            <span className="truncate text-xs text-soft">{describeWorkspace(workspace, tasks)}</span>
          </span>
          <span className="flex shrink-0 group-hover/workspace:invisible group-focus-within/workspace:invisible">
            {isCurrent ? <Check className="size-3.5" /> : <Kbd className="text-soft">⌘{index + 1}</Kbd>}
          </span>
        </button>
        <button
          type="button"
          className={cn(
            ICON_BUTTON,
            "absolute top-1/2 right-1.5 size-6 -translate-y-1/2 opacity-0 group-hover/workspace:opacity-100",
            "group-focus-within/workspace:opacity-100",
            "hover:bg-press [&_svg]:size-3.5",
          )}
          aria-label={`${workspace.name} settings`}
          title="Workspace settings"
          onClick={() => openSettings(workspace.id)}
        >
          <Ellipsis />
        </button>
      </div>
    );
  }

  return (
    <div className="relative min-w-0" ref={rootRef}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
        aria-label={`Workspace: ${current.name}`}
        className={cn(
          "ms-0.5 flex h-8 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full ps-2 pe-1.5",
          "text-[15.5px] font-bold tracking-[-0.022em] text-bright transition-colors duration-150",
          "hover:bg-press aria-expanded:bg-press",
          FOCUS_RING,
        )}
      >
        <span className="truncate">{current.name}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-soft" />
      </button>
      {isOpen && (
        <div role="dialog" aria-label="Workspaces" className={cn(
            MENU_POPUP,
            "fixed top-[calc(var(--topbar-height)-0.25rem)] left-(--workspace-titlebar-content-left) w-72 origin-top-left",
            "transition-[opacity,scale] duration-150 ease-fluid starting:scale-[.96] starting:opacity-0",
          )}>
          <MenuLabel>Workspaces</MenuLabel>
          {workspaces.map((workspace, index) => (
            <div key={workspace.id} className="relative" {...drag.targetProps(index)}>
              {drag.indicatorAt(index) === "before" && (
                <span aria-hidden="true" className={cn(DROP_INDICATOR, "-top-px")} />
              )}
              {renderWorkspaceRow(workspace, index)}
              {workspace.id === current.id && workspace.projects.length > 0 && (
                <ul className="mb-1 ms-4 flex flex-col border-l border-line ps-2">
                  {workspace.projects.map((project) => (
                    <WorkspaceProjectRow key={project.id} project={project} onRemove={actions.onRemoveProject} />
                  ))}
                </ul>
              )}
              {drag.indicatorAt(index) === "after" && (
                <span aria-hidden="true" className={cn(DROP_INDICATOR, "-bottom-px")} />
              )}
            </div>
          ))}
          <MenuSeparator />
          <button type="button" className={MENU_ITEM} onClick={addProject}>
            <FolderPlus />
            Add project…
          </button>
          <button
            type="button"
            className={MENU_ITEM}
            onClick={() => setEditing({ kind: "rename", workspaceId: current.id })}
          >
            <Pencil />
            Rename {current.name}
          </button>
          {editing.kind === "create" ? (
            <div className={MENU_ITEM}>
              <Plus />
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
            <button type="button" className={MENU_ITEM} onClick={() => setEditing({ kind: "create" })}>
              <Plus />
              New workspace
            </button>
          )}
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
