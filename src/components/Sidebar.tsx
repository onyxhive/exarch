import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronRight, FolderPlus, GitPullRequest, Search, Settings, SquarePen, Undo2, X } from "lucide-react";
import type { CollapsedSections } from "../collapsedSections";
import { isBlocked, STATUS_WORD, statusSectionsOf, waitingTasksOf } from "../status";
import type { Task, TaskStatus, Workspace } from "../types";
import { useMessageMatches } from "../useMessageMatches";
import { LiveMark, ProjectMark } from "./SidebarMarks";
import { SidebarPeek, type PeekActions } from "./SidebarPeek";
import { isRowShortcut } from "./sidebarKeys";
import { CAPSULE_BUTTON, cn, FOCUS_RING, ICON_BUTTON, Kbd, OUTLINE_BUTTON } from "./ui";
import { useNow } from "./useNow";
import { formatDuration } from "./WorkingRow";

export interface SidebarActions extends PeekActions {
  onSelect: (taskId: string) => void;
  onMarkDone: (taskId: string) => void;
  onReopen: (taskId: string) => void;
  onRestore: (taskId: string, status: TaskStatus) => void;
  onNewChat: (projectId?: string) => void;
  onAddProject: () => void;
  onTogglePullRequests: () => void;
  onToggleSettings: () => void;
  onPeek: (taskId: string) => void;
}

interface SidebarProps {
  workspace: Workspace;
  tasks: Task[];
  unreadTaskIds: ReadonlySet<string>;
  sections: CollapsedSections;
  selectedTaskId: string | null;
  isOpen: boolean;
  isNewChatActive: boolean;
  isPullRequestsActive: boolean;
  settingsNav: ReactNode | null;
  header: ReactNode;
  usage: ReactNode;
  notifications: ReactNode;
  actions: SidebarActions;
}

const MS_PER_SECOND = 1000;
const PEEK_OPEN_MS = 350;
const PEEK_KEY_OPEN_MS = 220;
const PEEK_LEAVE_MS = 160;
const UNDO_MS = 5000;

const META_LINE = "flex min-w-0 items-center gap-1.5 text-[12.5px] leading-[17px] text-dim";

const SECTION_HEADER = cn(
  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-1 rounded-row pr-2 pl-2.5 text-left text-[13px]",
  "font-medium text-soft transition-colors duration-150 hover:bg-hover hover:text-bright",
  FOCUS_RING,
);

function matchesQuery(task: Task, projectName: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return task.title.toLowerCase().includes(needle) || projectName.toLowerCase().includes(needle);
}

function checksDotClass(task: Task): string | null {
  const checks = task.pr?.checks;
  if (!checks || checks.total === 0 || task.pr?.state !== "OPEN") return null;
  if (checks.failed > 0) return "bg-bad";
  if (checks.pending > 0) return "bg-dim";
  return "bg-good";
}

interface RowTone {
  title: string;
  status: string;
}

function rowToneOf(task: Task, isUnread: boolean, isActive: boolean): RowTone {
  if (isBlocked(task.status)) return { title: "font-semibold text-bright", status: "font-semibold text-bright" };
  if (task.status === "failed") return { title: cn("font-medium", isActive ? "text-bright" : "text-text"), status: "font-semibold text-bad" };
  if (task.status === "review" && isUnread) return { title: "font-semibold text-bright", status: "font-semibold text-text" };
  if (task.status === "review" || task.status === "done") {
    return { title: isActive ? "font-medium text-bright" : "font-normal text-soft", status: "font-normal text-dim" };
  }
  return { title: cn("font-medium", isActive ? "text-bright" : "text-text"), status: "font-medium text-soft" };
}

function RowStatus({ task, tone, now }: { task: Task; tone: string; now: number }) {
  if (task.status === "running") {
    const seconds = Math.max(0, Math.floor((now - task.workingSince) / MS_PER_SECOND));
    return (
      <span className={cn("ms-auto flex shrink-0 items-center gap-1.5", tone)}>
        <LiveMark />
        <time className="tabular-nums">{formatDuration(seconds)}</time>
      </span>
    );
  }
  if (task.status === "done") {
    return (
      <span className="ms-auto shrink-0">
        <time>{task.elapsed}</time>
      </span>
    );
  }
  return (
    <span className={cn("ms-auto flex shrink-0 items-center gap-1.5", tone)}>
      {isBlocked(task.status) && <span aria-hidden="true" className="size-1.5 rounded-full bg-call" />}
      {STATUS_WORD[task.status]}
    </span>
  );
}

interface ThreadRowProps {
  task: Task;
  onSettle: (task: Task) => void;
  projectName: string;
  isActive: boolean;
  isUnread: boolean;
  isPeeked: boolean;
  isSpaced: boolean;
  now: number;
  actions: SidebarActions;
  onHover: (task: Task | null, row: HTMLElement | null) => void;
  onKeyFocus: (task: Task, row: HTMLElement) => void;
  onRowKey: (event: KeyboardEvent<HTMLButtonElement>, task: Task) => void;
}

function ThreadRow(props: ThreadRowProps) {
  const { task, projectName, isActive, isUnread, isPeeked, isSpaced, now, actions } = props;
  const tone = rowToneOf(task, isUnread, isActive);
  const isSettled = task.status === "done";
  const settleLabel = isSettled ? "Reopen" : "Mark done";
  const isWaitingRow = task.status !== "running" && !isSettled;
  const dotClass = checksDotClass(task);

  return (
    <li
      data-task-id={task.id}
      onPointerEnter={(event) => props.onHover(task, event.currentTarget)}
      onPointerLeave={() => props.onHover(null, null)}
      className={cn(
        "group/row relative list-none rounded-row transition-colors duration-100",
        isSpaced && "mt-3",
        isActive ? "bg-sel shadow-lift-sel" : isPeeked ? "bg-press" : "hover:bg-hover",
      )}
    >
      <button
        type="button"
        aria-current={isActive || undefined}
        aria-expanded={isBlocked(task.status) && !isActive ? isPeeked : undefined}
        onClick={() => actions.onSelect(task.id)}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) props.onKeyFocus(task, event.currentTarget.parentElement!);
        }}
        onKeyDown={(event) => props.onRowKey(event, task)}
        className={cn("block w-full cursor-pointer select-none rounded-row px-2.5 pt-2 pb-[9px] text-left", FOCUS_RING)}
      >
        <span className={cn(META_LINE, isActive && "text-soft")}>
          <ProjectMark name={projectName} />
          <span className={cn("min-w-0 truncate", (isBlocked(task.status) || isActive) && "text-text")}>
            {projectName}
          </span>
          <span className={cn("ms-auto flex shrink-0", "group-hover/row:invisible")}>
            <RowStatus task={task} tone={tone.status} now={now} />
          </span>
        </span>
        <span className={cn("mt-0.5 mb-px block truncate text-[13.5px] leading-5", tone.title)}>{task.title}</span>
        <span className={cn(META_LINE, isActive && "text-soft")}>
          <span className="min-w-0 truncate">{task.branch ?? "main"}</span>
          {task.pr && (
            <span className="inline-flex shrink-0 items-center gap-1 text-soft">
              #{task.pr.number}
              {dotClass && <span aria-hidden="true" className={cn("size-1.5 rounded-full", dotClass)} />}
            </span>
          )}
          {isWaitingRow && <time className="ms-auto shrink-0 ps-1">{task.elapsed}</time>}
        </span>
      </button>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`${settleLabel}: ${task.title}`}
        title={`${settleLabel} (E)`}
        onClick={() => props.onSettle(task)}
        className={cn(
          "pointer-events-none absolute top-[5px] right-1.5 grid size-6 cursor-pointer place-items-center rounded-full",
          "bg-control text-bright opacity-0 transition-opacity duration-100 hover:bg-control-on",
          "group-hover/row:pointer-events-auto group-hover/row:opacity-100 [&_svg]:size-3.5",
        )}
      >
        {isSettled ? <Undo2 /> : <Check />}
      </button>
    </li>
  );
}

interface SectionProps {
  title: string;
  tasks: Task[];
  isExpanded: boolean;
  isBig: boolean;
  onToggle: () => void;
  selectedTaskId: string | null;
  row: (task: Task, index: number, list: Task[]) => ReactNode;
}

function Section({ title, tasks, isExpanded, isBig, onToggle, selectedTaskId, row }: SectionProps) {
  const shown = isExpanded ? tasks : tasks.filter((task) => task.id === selectedTaskId);
  return (
    <section aria-label={title} className={cn("flex min-h-0 flex-col", isBig ? "flex-auto" : "flex-none")}>
      <button type="button" aria-expanded={isExpanded} onClick={onToggle} className={SECTION_HEADER}>
        <span>{title}</span>
        <span className="ms-auto tabular-nums">{tasks.length}</span>
        <ChevronRight
          aria-hidden
          className={cn(
            "size-[15px] shrink-0 transition-transform duration-200 ease-fluid motion-reduce:transition-none",
            isExpanded && "rotate-90",
          )}
        />
      </button>
      {shown.length > 0 && (
        <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto pb-0.5">{shown.map(row)}</ul>
      )}
    </section>
  );
}

function SearchField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return (
    <div
      className={cn(
        "flex h-9 min-w-0 flex-1 items-center rounded-full bg-fill pr-1 pl-[11px]",
        "focus-within:shadow-[inset_0_0_0_1px_var(--field-line)]",
      )}
    >
      <label className="flex h-full min-w-0 flex-1 items-center gap-2 text-soft">
        <Search aria-hidden className="size-4 shrink-0" />
        <input
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          type="text"
          value={query}
          placeholder="Search"
          aria-label="Search chats"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && onChange("")}
          className="w-full min-w-0 bg-transparent text-[13.5px] text-bright outline-none placeholder:text-soft"
        />
      </label>
      {query && (
        <button
          type="button"
          className={cn(ICON_BUTTON, "size-7")}
          aria-label="Clear search"
          onClick={() => onChange("")}
        >
          <X />
        </button>
      )}
    </div>
  );
}

function EmptyNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="px-4 py-6 text-center text-[13px] leading-5 text-soft">
      <b className="mb-[3px] block font-semibold text-text">{title}</b>
      {children}
    </div>
  );
}

function peekShortcutTarget(event: KeyboardEvent<HTMLButtonElement>): string | null {
  if (event.key === "Enter" && event.metaKey) return "[data-peek-allow]";
  if (/^[1-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
    return `[data-peek-option="${event.key}"]`;
  }
  return null;
}

function runningNote(count: number): string {
  if (count === 1) return "1 chat is running. You see it here when it finishes or has a question.";
  return `${count} chats are running. You see them here when they finish or have a question.`;
}

interface MarkedDone {
  taskId: string;
  previous: TaskStatus;
  markedAt: number;
}

function stillUndoable(marks: MarkedDone[], now: number): MarkedDone[] {
  return marks.filter((mark) => now - mark.markedAt < UNDO_MS);
}

function UndoBar({ onUndo }: { onUndo: () => void }) {
  return (
    <div
      className={cn(
        "mx-2.5 mt-1 mb-0.5 flex h-10 shrink-0 items-center rounded-full bg-float pr-[5px] pl-4 text-sm font-medium",
        "text-bright shadow-lift-2 transition-[opacity,translate] duration-200 ease-fluid",
        "starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0",
      )}
    >
      Marked done
      <button type="button" className={cn(OUTLINE_BUTTON, "ms-auto h-7.5 px-3 text-[13px]")} onClick={onUndo}>
        Undo
        <Kbd className="text-soft">⌘Z</Kbd>
      </button>
    </div>
  );
}

interface PeekState {
  taskId: string;
  row: HTMLElement;
  byKey: boolean;
}

export function Sidebar(props: SidebarProps) {
  const { workspace, tasks, sections, selectedTaskId, isOpen, header, actions, unreadTaskIds } = props;
  const [query, setQuery] = useState("");
  const [peek, setPeek] = useState<PeekState | null>(null);
  const peekTimer = useRef(0);
  const mutedPeekTaskId = useRef<string | null>(null);
  const [markedDone, setMarkedDone] = useState<MarkedDone[]>([]);
  const asideRef = useRef<HTMLElement>(null);
  const messageMatches = useMessageMatches(query, workspace.id);
  const isSearching = query.trim().length > 0;
  const projectNames = new Map(workspace.projects.map((project) => [project.id, project.name]));
  const projectNameOf = (task: Task) => projectNames.get(task.projectId) ?? "removed project";
  const hasRunning = tasks.some((task) => task.status === "running");
  const now = useNow(hasRunning);
  const waiting = waitingTasksOf(tasks);
  const sectionsById = new Map(statusSectionsOf(tasks).map((section) => [section.group.id, section.tasks]));
  const running = sectionsById.get("running") ?? [];
  const done = sectionsById.get("done") ?? [];
  const hits = isSearching
    ? tasks.filter((task) => matchesQuery(task, projectNameOf(task), query) || messageMatches.has(task.id))
    : [];
  const peekTask = peek ? (tasks.find((task) => task.id === peek.taskId) ?? null) : null;
  const isDoneExpanded = !sections.isCollapsed("done");

  useEffect(() => () => window.clearTimeout(peekTimer.current), []);

  useEffect(() => {
    if (markedDone.length === 0) return;
    const expiresIn = markedDone[0].markedAt + UNDO_MS - Date.now();
    const timer = window.setTimeout(() => setMarkedDone((marks) => stillUndoable(marks, Date.now())), expiresIn);
    function undoByShortcut(event: globalThis.KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.matches("input, textarea, [contenteditable]") ?? false;
      if (!event.metaKey || event.shiftKey || event.key.toLowerCase() !== "z" || isTyping) return;
      event.preventDefault();
      undoMarkDone();
    }
    window.addEventListener("keydown", undoByShortcut);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", undoByShortcut);
    };
  }, [markedDone]);

  function settle(task: Task) {
    if (task.status === "done") {
      actions.onReopen(task.id);
      return;
    }
    actions.onMarkDone(task.id);
    const mark = { taskId: task.id, previous: task.status, markedAt: Date.now() };
    setMarkedDone((marks) => [...stillUndoable(marks, mark.markedAt).filter((existing) => existing.taskId !== task.id), mark]);
  }

  function undoMarkDone() {
    const latest = stillUndoable(markedDone, Date.now()).at(-1);
    if (!latest) return;
    actions.onRestore(latest.taskId, latest.previous);
    setMarkedDone((marks) => marks.filter((mark) => mark !== latest));
  }

  useEffect(() => {
    if (!peek) return;
    if (!peekTask || !isBlocked(peekTask.status) || peekTask.id === selectedTaskId || !isOpen) setPeek(null);
  }, [peek, peekTask, selectedTaskId, isOpen]);

  function canPeek(task: Task): boolean {
    return isBlocked(task.status) && task.id !== selectedTaskId;
  }

  function schedulePeek(next: PeekState | null, delay: number) {
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => {
      if (next) actions.onPeek(next.taskId);
      setPeek(next);
    }, delay);
  }

  function hoverRow(task: Task | null, row: HTMLElement | null) {
    if (peek?.byKey) return;
    if (task && row && canPeek(task)) {
      if (peek?.taskId === task.id) window.clearTimeout(peekTimer.current);
      else schedulePeek({ taskId: task.id, row, byKey: false }, PEEK_OPEN_MS);
      return;
    }
    if (peek) schedulePeek(null, PEEK_LEAVE_MS);
    else window.clearTimeout(peekTimer.current);
  }

  function keyFocusRow(task: Task, row: HTMLElement) {
    if (mutedPeekTaskId.current === task.id) return;
    mutedPeekTaskId.current = null;
    if (canPeek(task)) schedulePeek({ taskId: task.id, row, byKey: true }, PEEK_KEY_OPEN_MS);
    else if (peek) schedulePeek(null, 0);
  }

  function closePeek(returnFocus: boolean) {
    window.clearTimeout(peekTimer.current);
    if (returnFocus && peek) {
      mutedPeekTaskId.current = peek.taskId;
      peek.row.querySelector<HTMLButtonElement>("button")?.focus();
    }
    setPeek(null);
  }

  function rowKey(event: KeyboardEvent<HTMLButtonElement>, task: Task) {
    if (event.key.toLowerCase() === "e" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      settle(task);
      event.preventDefault();
      return;
    }
    if (isRowShortcut(event.key, event.metaKey)) event.stopPropagation();
    if (peek?.taskId !== task.id) return;
    const peekButton = peekShortcutTarget(event);
    if (peekButton !== null) {
      event.preventDefault();
      event.stopPropagation();
      document.querySelector<HTMLButtonElement>(`[data-sidebar-peek] ${peekButton}`)?.click();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      mutedPeekTaskId.current = task.id;
      closePeek(false);
      return;
    }
    if ((event.key === "ArrowRight" || (event.key === "Tab" && !event.shiftKey)) && peek) {
      const first = document.querySelector<HTMLButtonElement>("[data-sidebar-peek] button");
      if (!first) return;
      event.preventDefault();
      first.focus();
    }
  }

  function row(task: Task, index: number, list: Task[]) {
    const previous = list[index - 1];
    const isSpaced = !isSearching && !!previous && isBlocked(previous.status) && !isBlocked(task.status) && isWaitingList(list);
    return (
      <ThreadRow
        key={task.id}
        task={task}
        onSettle={settle}
        projectName={projectNameOf(task)}
        isActive={task.id === selectedTaskId}
        isUnread={unreadTaskIds.has(task.id)}
        isPeeked={peek?.taskId === task.id}
        isSpaced={isSpaced}
        now={now}
        actions={actions}
        onHover={hoverRow}
        onKeyFocus={keyFocusRow}
        onRowKey={rowKey}
      />
    );
  }

  function isWaitingList(list: Task[]): boolean {
    return list === waiting;
  }

  function renderList() {
    if (workspace.projects.length === 0) {
      return (
        <EmptyNote title="No projects yet">
          Add a project first, then say what you want built.
          <br />
          <button type="button" className={cn(OUTLINE_BUTTON, "mt-3.5 h-7 px-3 text-[13px]")} onClick={actions.onAddProject}>
            Add project
          </button>
        </EmptyNote>
      );
    }
    if (isSearching) {
      if (hits.length === 0) {
        return (
          <EmptyNote title="No chats found">
            Nothing in {workspace.name} matches “{query.trim()}”.
          </EmptyNote>
        );
      }
      return <ul className="flex flex-col gap-0.5">{hits.map(row)}</ul>;
    }
    if (waiting.length === 0) {
      const hasChats = tasks.length > 0;
      return (
        <EmptyNote title={hasChats ? "Nothing needs you" : "No chats yet"}>
          {running.length > 0 ? runningNote(running.length) : "Say what you want built and it starts right away."}
          {!props.isNewChatActive && (
            <>
              <br />
              <button
                type="button"
                className={cn(OUTLINE_BUTTON, "mt-3.5 h-7 px-3 text-[13px]")}
                onClick={() => actions.onNewChat()}
              >
                New chat
              </button>
            </>
          )}
        </EmptyNote>
      );
    }
    return <ul className="flex flex-col gap-0.5">{waiting.map(row)}</ul>;
  }

  return (
    <aside
      ref={asideRef}
      aria-label="Chats"
      inert={!isOpen}
      className={cn(
        "absolute top-(--float-gap) bottom-(--float-gap) left-(--float-gap) flex w-(--sidebar-width) flex-col",
        "rounded-sidebar bg-side text-text shadow-[var(--e-side),0_0_0_40px_var(--main)]",
        "[--dim:#52525a] [--soft:#4c4c53] dark:[--dim:#aeb0b4] dark:[--soft:#b9bbbf] dark:[--text:#dddedd]",
        "motion-reduce:transition-none",
        isOpen
          ? "[transition:translate_var(--spring),visibility_0s]"
          : "invisible -translate-x-[calc(100%+16px)] [transition:translate_var(--spring),visibility_0s_420ms]",
      )}
    >
      <div
        data-tauri-drag-region
        className={cn(
          "mb-1 flex h-[calc(var(--topbar-height)-2*var(--float-gap))] shrink-0 items-center pr-2",
          "pl-[calc(var(--workspace-titlebar-content-left)-var(--float-gap))]",
        )}
      >
        {header}
      </div>
      {props.settingsNav ?? (
        <>
          <div className="flex shrink-0 items-center gap-1.5 px-2 pb-2">
            <SearchField query={query} onChange={setQuery} />
            <div className="capsule-quiet">
              <button type="button" className={CAPSULE_BUTTON} aria-label="Add project" title="Add project" onClick={actions.onAddProject}>
                <FolderPlus />
              </button>
              <button
                type="button"
                className={CAPSULE_BUTTON}
                aria-label="New chat"
                aria-pressed={props.isNewChatActive}
                title="New chat (⌘N)"
                onClick={() => actions.onNewChat()}
              >
                <SquarePen />
              </button>
            </div>
          </div>
          <nav
            aria-label="Chats that need you"
            className={cn(
              "min-h-[76px] flex-[1_1_0] overflow-y-auto px-1.5 pt-0.5 pb-[18px]",
              "[mask:linear-gradient(#000_calc(100%-20px),transparent)]",
            )}
          >
            {renderList()}
          </nav>
          {!isSearching && workspace.projects.length > 0 && (running.length > 0 || done.length > 0) && (
            <div className={cn("flex max-h-[48%] min-h-0 flex-col px-1.5", isDoneExpanded ? "shrink-0" : "shrink")}>
              {running.length > 0 && (
                <Section
                  title="Running"
                  tasks={running}
                  isExpanded={!sections.isCollapsed("running")}
                  isBig={false}
                  onToggle={() => sections.toggle("running")}
                  selectedTaskId={selectedTaskId}
                  row={row}
                />
              )}
              {done.length > 0 && (
                <Section
                  title="Done"
                  tasks={done}
                  isExpanded={isDoneExpanded}
                  isBig={isDoneExpanded}
                  onToggle={() => sections.toggle("done")}
                  selectedTaskId={selectedTaskId}
                  row={row}
                />
              )}
            </div>
          )}
          <div role="status" aria-live="polite" className="contents">
            {markedDone.length > 0 && <UndoBar onUndo={undoMarkDone} />}
          </div>
          <div className="flex shrink-0 px-2 pt-1.5 pb-2">
            <div className="capsule-quiet grid flex-1 grid-cols-4">
              <button
                type="button"
                className={cn(CAPSULE_BUTTON, "w-full")}
                aria-label="Settings"
                title="Settings (⌘,)"
                onClick={actions.onToggleSettings}
              >
                <Settings />
              </button>
              <button
                type="button"
                className={cn(CAPSULE_BUTTON, "w-full")}
                aria-label="Pull requests"
                title="Pull requests"
                aria-pressed={props.isPullRequestsActive}
                onClick={actions.onTogglePullRequests}
              >
                <GitPullRequest />
              </button>
              <div className="flex *:flex-1">{props.usage}</div>
              <div className="flex *:flex-1">{props.notifications}</div>
            </div>
          </div>
          {peek && peekTask && asideRef.current && (
            <SidebarPeek
              key={peek.taskId}
              task={peekTask}
              row={peek.row}
              sidebar={asideRef.current}
              byKey={peek.byKey}
              actions={actions}
              onOpen={() => {
                closePeek(false);
                actions.onSelect(peekTask.id);
              }}
              onPointerEnter={() => window.clearTimeout(peekTimer.current)}
              onPointerLeave={() => !peek.byKey && schedulePeek(null, PEEK_LEAVE_MS)}
              onClose={closePeek}
            />
          )}
        </>
      )}
    </aside>
  );
}
