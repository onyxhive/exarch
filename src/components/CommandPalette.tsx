import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ChartNoAxesColumn,
  FolderPlus,
  GitPullRequest,
  PanelLeft,
  Search,
  Settings,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import { isBlocked, isWaiting, STATUS_WORD, waitingTasksOf } from "../status";
import type { Project, Task } from "../types";
import { ProjectMark } from "./SidebarMarks";
import { cn, Kbd } from "./ui";

export interface PaletteActions {
  onOpenChat: (taskId: string) => void;
  onNewChat: (projectId?: string) => void;
  onNextWaiting: (() => void) | null;
  onAddProject: () => void;
  onPullRequests: (() => void) | null;
  onUsage: () => void;
  onSettings: () => void;
  onToggleSidebar: () => void;
}

interface CommandPaletteProps {
  tasks: Task[];
  workspaceTaskIds: ReadonlySet<string>;
  projects: Project[];
  workspaceProjects: Project[];
  workspaceNameOf: (workspaceId: string) => string;
  actions: PaletteActions;
  onClose: () => void;
}

interface PaletteOption {
  id: string;
  content: ReactNode;
  run: () => void;
}

interface PaletteGroup {
  title: string;
  options: PaletteOption[];
}

interface PaletteAction {
  title: string;
  icon: LucideIcon;
  keys: string;
  run: () => void;
}

const CHATS_SHOWN = 4;
const CHATS_FOUND = 6;
const ACTIONS_SHOWN = 5;
const ACTIONS_FOUND = 8;
const PROJECTS_SHOWN = 3;
const PROJECTS_FOUND = 5;

function contains(text: string, query: string): boolean {
  return text.toLowerCase().includes(query);
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const start = query ? text.toLowerCase().indexOf(query) : -1;
  if (start < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, start)}
      <mark className="rounded bg-chip text-bright">{text.slice(start, start + query.length)}</mark>
      {text.slice(start + query.length)}
    </>
  );
}

function focusAfterPalette(previous: HTMLElement | null) {
  if (previous?.isConnected && previous !== document.body) {
    previous.focus();
    return;
  }
  const fallback = document.querySelector<HTMLElement>("main textarea") ?? document.querySelector<HTMLElement>("main");
  fallback?.focus();
}

export function CommandPalette(props: CommandPaletteProps) {
  const { tasks, projects, actions, onClose } = props;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();
  const projectName = (projectId: string) => projects.find((project) => project.id === projectId)?.name ?? "";

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => focusAfterPalette(previous);
  }, []);

  const paletteActions: PaletteAction[] = [
    ...(actions.onNextWaiting
      ? [{ title: "Next chat that needs you", icon: ArrowDown, keys: "⌘G", run: actions.onNextWaiting }]
      : []),
    { title: "New chat", icon: SquarePen, keys: "⌘N", run: () => actions.onNewChat() },
    ...(actions.onPullRequests
      ? [{ title: "Pull requests", icon: GitPullRequest, keys: "", run: actions.onPullRequests }]
      : []),
    { title: "Usage", icon: ChartNoAxesColumn, keys: "", run: actions.onUsage },
    { title: "Settings", icon: Settings, keys: "⌘,", run: actions.onSettings },
    { title: "Add project", icon: FolderPlus, keys: "", run: actions.onAddProject },
    { title: "Hide or show the sidebar", icon: PanelLeft, keys: "⌘B", run: actions.onToggleSidebar },
  ];

  const chats = needle
    ? tasks.filter((task) => contains(task.title, needle) || contains(projectName(task.projectId), needle)).slice(0, CHATS_FOUND)
    : waitingTasksOf(tasks.filter((task) => props.workspaceTaskIds.has(task.id))).slice(0, CHATS_SHOWN);
  const matchedActions = paletteActions
    .filter((action) => contains(action.title, needle))
    .slice(0, needle ? ACTIONS_FOUND : ACTIONS_SHOWN);
  const newChatProjects = (needle ? projects.filter((project) => contains(project.name, needle)) : props.workspaceProjects).slice(
    0,
    needle ? PROJECTS_FOUND : PROJECTS_SHOWN,
  );

  const groups: PaletteGroup[] = [
    {
      title: "Chats",
      options: chats.map((task) => ({
        id: `chat-${task.id}`,
        run: () => actions.onOpenChat(task.id),
        content: (
          <>
            <ProjectMark name={projectName(task.projectId)} />
            <span className="min-w-0 truncate">
              <Highlighted text={task.title} query={needle} />
            </span>
            <span className="min-w-0 truncate text-[13px] text-soft">{projectName(task.projectId)}</span>
            <span
              className={cn(
                "ms-auto shrink-0 text-[13px]",
                isBlocked(task.status) ? "font-semibold text-bright" : "text-soft",
              )}
            >
              {isWaiting(task.status) || task.status === "running" || task.status === "done" ? STATUS_WORD[task.status] : ""}
            </span>
          </>
        ),
      })),
    },
    {
      title: "Actions",
      options: matchedActions.map((action) => ({
        id: `action-${action.title}`,
        run: action.run,
        content: (
          <>
            <action.icon aria-hidden className="size-[17px] shrink-0 text-soft" />
            <span className="min-w-0 truncate">
              <Highlighted text={action.title} query={needle} />
            </span>
            {action.keys && <Kbd className="ms-auto text-soft">{action.keys}</Kbd>}
          </>
        ),
      })),
    },
    {
      title: "New chat in",
      options: newChatProjects.map((project) => ({
        id: `project-${project.id}`,
        run: () => actions.onNewChat(project.id),
        content: (
          <>
            <ProjectMark name={project.name} />
            <span className="min-w-0 truncate">
              <Highlighted text={project.name} query={needle} />
            </span>
            <span className="ms-auto shrink-0 text-[13px] text-soft">{props.workspaceNameOf(project.workspaceId)}</span>
          </>
        ),
      })),
    },
  ].filter((group) => group.options.length > 0);

  const options = groups.flatMap((group) => group.options);
  const active = Math.max(0, Math.min(activeIndex, options.length - 1));

  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  function run(index: number) {
    const option = options[index];
    if (!option) return;
    onClose();
    option.run();
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      return;
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length > 0) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : options.length - 1;
      setActiveIndex((active + step) % options.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    }
  }

  let optionIndex = 0;

  return createPortal(
    <div className="fixed inset-0 z-50" onKeyDown={handleKey}>
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-scrim transition-opacity duration-200 starting:opacity-0"
        onPointerDown={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search everything"
        className={cn(
          "surface-sheet absolute top-[max(13vh,calc(var(--topbar-height)+12px))] left-1/2 flex",
          "max-h-[min(520px,74vh)] w-[min(620px,calc(100vw-40px))] -translate-x-1/2 flex-col overflow-hidden rounded-[24px]",
          "origin-top transition-[opacity,scale] duration-200 ease-fluid starting:scale-[.97] starting:opacity-0",
          "motion-reduce:transition-opacity motion-reduce:starting:scale-100",
        )}
      >
        <label className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line-2 px-5 text-soft">
          <Search aria-hidden className="size-[19px] shrink-0" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            aria-activedescendant={options.length > 0 ? `palette-option-${active}` : undefined}
            aria-label="Search chats, projects and actions"
            placeholder="Search chats, projects and actions"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            className="min-w-0 flex-1 bg-transparent text-base text-bright outline-none placeholder:text-soft"
          />
        </label>
        <div
          ref={listRef}
          id="command-palette-results"
          role="listbox"
          aria-label="Results"
          className="overflow-y-auto overscroll-contain px-2 pt-1.5 pb-2"
        >
          {groups.map((group, groupIndex) => (
            <div key={group.title} role="group" aria-labelledby={`palette-group-${groupIndex}`}>
              <div id={`palette-group-${groupIndex}`} role="presentation" className="px-3 pt-2.5 pb-1 text-[12.5px] text-soft">
                {group.title}
              </div>
              {group.options.map((option) => {
                const index = optionIndex++;
                const isActive = index === active;
                return (
                  <div
                    key={option.id}
                    id={`palette-option-${index}`}
                    role="option"
                    aria-selected={isActive}
                    onPointerMove={() => index !== active && setActiveIndex(index)}
                    onClick={() => run(index)}
                    className={cn(
                      "flex h-9 cursor-pointer items-center gap-[11px] rounded-[13px] px-3 text-sm text-text",
                      isActive && "bg-pop-on text-bright",
                    )}
                  >
                    {option.content}
                  </div>
                );
              })}
            </div>
          ))}
          {options.length === 0 && (
            <div role="status" className="px-4 py-6 text-center text-[13px] leading-5 text-soft">
              <b className="mb-[3px] block font-semibold text-text">Nothing found</b>
              Try a chat title, a project or an action.
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
