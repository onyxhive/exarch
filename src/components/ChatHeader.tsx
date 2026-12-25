import { useEffect, useRef, useState } from "react";
import { MessagesSquare, PanelBottom, PanelRight, SquareMenu, type LucideIcon } from "lucide-react";
import { gitApi } from "../gitApi";
import type { Project, Task } from "../types";
import { useLoaded } from "../useLoaded";
import type { SidePanelView } from "../useWorkbench";
import { ThreadDetails } from "./ThreadDetails";
import { cn, FOCUS_RING } from "./ui";

const TOOL_BUTTON_WIDTH = 30;
const CAPSULE_PADDING = 3;
const DETAILS_SHORTCUT_CODE = "KeyI";

export interface ChatHeaderActions {
  onToggleSidePanel: () => void;
  onToggleTerminal: () => void;
  onToggleSideChat: () => void;
  onOpenSidePanel: (view: SidePanelView) => void;
}

interface ChatHeaderProps {
  task: Task;
  project: Project | undefined;
  isSidePanelOpen: boolean;
  isTerminalOpen: boolean;
  sideChat: { isOpen: boolean; blockedReason: string | null };
  actions: ChatHeaderActions;
}

interface Tool {
  label: string;
  shortcut: string;
  Icon: LucideIcon;
  isPressed: boolean;
  disabledReason?: string | null;
  onToggle: () => void;
}

const PROJECT_MARK = cn(
  "grid size-4.5 shrink-0 place-items-center rounded-md bg-tile",
  "text-[11px] font-semibold text-tile-text",
);

const TOOL_BUTTON = cn(
  "relative inline-flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-soft",
  "transition-[color,opacity] duration-150 hover:text-bright active:opacity-70 aria-pressed:text-bright",
  "aria-disabled:cursor-default aria-disabled:opacity-45 aria-disabled:hover:text-soft aria-disabled:active:opacity-45",
  "[&_svg]:size-4.5 [&_svg]:shrink-0",
  FOCUS_RING,
);

function useChatStatus(task: Task) {
  return useLoaded(`${task.id}:${task.status}`, () => gitApi.status({ chat: task.id }));
}

function projectLetter(name: string): string {
  const [, afterPrefix] = name.split(/-(.+)/);
  return (afterPrefix ?? name).charAt(0).toUpperCase();
}

function thumbClipOf(tools: Tool[], lastRange: { current: [number, number] }): { clipPath: string; opacity: number } {
  const pressed = tools.flatMap((tool, index) => (tool.isPressed ? [index] : []));
  if (pressed.length > 0) lastRange.current = [pressed[0], pressed[pressed.length - 1]];
  const [first, last] = lastRange.current;
  const width = tools.length * TOOL_BUTTON_WIDTH + CAPSULE_PADDING * 2;
  const left = CAPSULE_PADDING + first * TOOL_BUTTON_WIDTH;
  const right = width - CAPSULE_PADDING - (last + 1) * TOOL_BUTTON_WIDTH;
  return {
    clipPath: `inset(${CAPSULE_PADDING}px ${right}px ${CAPSULE_PADDING}px ${left}px round 9999px)`,
    opacity: pressed.length > 0 ? 1 : 0,
  };
}

function ToolsCapsule({ tools }: { tools: Tool[] }) {
  const lastRange = useRef<[number, number]>([0, 0]);
  return (
    <div data-tauri-drag-region className="fixed top-0 right-(--float-gap) z-40 flex h-(--topbar-height) items-center">
      <div role="group" aria-label="Show" className="capsule">
        <span
          aria-hidden="true"
          style={thumbClipOf(tools, lastRange)}
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full bg-thumb",
            "motion-spring transition-[clip-path,opacity] motion-reduce:transition-opacity",
          )}
        />
        {tools.map(({ label, shortcut, Icon, isPressed, disabledReason, onToggle }) => (
          <button
            key={label}
            type="button"
            className={TOOL_BUTTON}
            aria-label={label}
            aria-pressed={isPressed}
            aria-disabled={disabledReason ? true : undefined}
            title={disabledReason ? `${label}: ${disabledReason}` : `${label} (${shortcut})`}
            onClick={disabledReason ? undefined : onToggle}
          >
            <Icon aria-hidden strokeWidth={1.7} />
          </button>
        ))}
      </div>
    </div>
  );
}

function useDetailsShortcut(toggle: () => void) {
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.metaKey || event.shiftKey || event.altKey || event.ctrlKey) return;
      if (event.code !== DETAILS_SHORTCUT_CODE) return;
      event.preventDefault();
      toggleRef.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function ChatHeader({ task, project, isSidePanelOpen, isTerminalOpen, sideChat, actions }: ChatHeaderProps) {
  const status = useChatStatus(task);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const isDetailsShown = isDetailsOpen && !isSidePanelOpen;

  function toggleDetails() {
    if (isSidePanelOpen) {
      setIsDetailsOpen(true);
      actions.onToggleSidePanel();
      return;
    }
    setIsDetailsOpen(!isDetailsOpen);
  }

  useDetailsShortcut(toggleDetails);

  const tools: Tool[] = [
    { label: "Details", shortcut: "⌘I", Icon: SquareMenu, isPressed: isDetailsShown, onToggle: toggleDetails },
    {
      label: "Terminal",
      shortcut: "⌘J",
      Icon: PanelBottom,
      isPressed: isTerminalOpen,
      onToggle: actions.onToggleTerminal,
    },
    {
      label: "Side chat",
      shortcut: "⌘L",
      Icon: MessagesSquare,
      isPressed: sideChat.isOpen,
      disabledReason: sideChat.blockedReason,
      onToggle: actions.onToggleSideChat,
    },
    {
      label: "Side panel",
      shortcut: "⌘D",
      Icon: PanelRight,
      isPressed: isSidePanelOpen,
      onToggle: actions.onToggleSidePanel,
    },
  ];

  return (
    <>
      <nav
        aria-label="Chat breadcrumb"
        data-tauri-drag-region
        className={cn("min-w-0 flex-1", !isSidePanelOpen && !sideChat.isOpen && "pe-35")}
      >
        <ol data-tauri-drag-region className="m-0 flex min-w-0 list-none items-center gap-2 p-0 text-sm">
          {project && (
            <>
              <li className="flex min-w-0 shrink items-center gap-1.75 text-soft" title={project.name}>
                <span aria-hidden="true" className={PROJECT_MARK}>
                  {projectLetter(project.name)}
                </span>
                <span className="truncate" translate="no">{project.name}</span>
              </li>
              <li aria-hidden="true" className="mx-px shrink-0 text-[15px] text-ghost">
                /
              </li>
            </>
          )}
          <li aria-current="page" className="flex min-w-0 shrink items-center">
            <h1 className="truncate font-semibold tracking-[-0.005em] text-bright" title={task.title}>
              {task.title}
            </h1>
          </li>
        </ol>
      </nav>
      <ToolsCapsule tools={tools} />
      {isDetailsShown && (
        <ThreadDetails key={task.id} task={task} status={status} onOpenSidePanel={actions.onOpenSidePanel} />
      )}
    </>
  );
}
