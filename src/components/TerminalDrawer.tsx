import "@xterm/xterm/css/xterm.css";
import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { Plus, SquareTerminal, X } from "lucide-react";
import {
  attachTerminal,
  closeTerminal,
  openFirstTerminal,
  openTerminal,
  selectTerminal,
  useChatTerminals,
  type TerminalSession,
} from "../terminalSessions";
import { cn, FOCUS_RING, ICON_BUTTON, OUTLINE_BUTTON } from "./ui";

const MIN_HEIGHT = 140;
const MAX_HEIGHT_SHARE = 0.7;
const KEYBOARD_RESIZE_STEP = 24;
const KEYBOARD_RESIZE_STEPS: Record<string, number> = {
  ArrowUp: KEYBOARD_RESIZE_STEP,
  ArrowDown: -KEYBOARD_RESIZE_STEP,
};

interface TerminalDrawerProps {
  chatId: string;
  height: number;
  onHeightChange: (height: number) => void;
  onHide: () => void;
  onError: (message: string) => void;
}

export function clampedDrawerHeight(height: number): number {
  return Math.round(Math.min(Math.max(height, MIN_HEIGHT), window.innerHeight * MAX_HEIGHT_SHARE));
}

function TerminalViewport({ session }: { session: TerminalSession }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    attachTerminal(session, container);
    const refit = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) session.fit.fit();
    };
    refit();
    session.terminal.focus();
    const observer = new ResizeObserver(refit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [session]);

  return <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden ps-3.5 pe-2 pt-0.5 pb-2.5" />;
}

interface TerminalTabProps {
  session: TerminalSession;
  isActive: boolean;
}

function TerminalTab({ session, isActive }: TerminalTabProps) {
  return (
    <div
      className={cn(
        "group flex h-7.5 shrink-0 items-center rounded-full text-soft transition-colors duration-150",
        isActive ? "bg-raised text-bright shadow-lift-btn" : "hover:bg-hover",
      )}
    >
      <button
        type="button"
        aria-pressed={isActive}
        onClick={() => selectTerminal(session)}
        className={cn(
          "flex h-full cursor-pointer items-center gap-1.75 rounded-full ps-3 font-medium",
          isActive ? "pe-1.5" : "pe-3 group-hover:pe-1.5 group-has-focus-visible:pe-1.5",
          FOCUS_RING,
        )}
      >
        <SquareTerminal aria-hidden strokeWidth={1.7} className="size-3.75 shrink-0" />
        <span className={cn(session.hasExited && "line-through decoration-dim")}>{session.label}</span>
      </button>
      <button
        type="button"
        aria-label={`Close ${session.label}`}
        title="Close"
        onClick={() => closeTerminal(session.id)}
        className={cn(
          "me-1.5 size-5 cursor-pointer place-items-center rounded-full text-soft",
          "hover:bg-press hover:text-bright focus-visible:grid",
          isActive ? "grid" : "hidden group-hover:grid",
          FOCUS_RING,
        )}
      >
        <X strokeWidth={2.2} className="size-3.25" />
      </button>
    </div>
  );
}

function useDragToResize(height: number, onHeightChange: (height: number) => void) {
  const dragStart = useRef<{ pointerY: number; height: number } | null>(null);
  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      dragStart.current = { pointerY: event.clientY, height };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!dragStart.current) return;
      onHeightChange(clampedDrawerHeight(dragStart.current.height + dragStart.current.pointerY - event.clientY));
    },
    onPointerUp: () => {
      dragStart.current = null;
    },
  };
}

export function TerminalDrawer({ chatId, height, onHeightChange, onHide, onError }: TerminalDrawerProps) {
  const { sessions, activeId } = useChatTerminals(chatId);
  const active = sessions.find((session) => session.id === activeId) ?? sessions.at(-1) ?? null;
  const dragHandlers = useDragToResize(height, onHeightChange);

  useEffect(() => {
    openFirstTerminal(chatId).catch((error) => onError(String(error)));
  }, []);

  function addTerminal() {
    openTerminal(chatId).catch((error) => onError(String(error)));
  }

  return (
    <section aria-label="Terminal" style={{ height }} className="relative flex shrink-0 flex-col border-t border-line bg-main text-[13.5px] leading-[19px]">
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize terminal"
        aria-valuenow={height}
        aria-valuemin={MIN_HEIGHT}
        aria-valuemax={clampedDrawerHeight(Number.MAX_SAFE_INTEGER)}
        tabIndex={0}
        onKeyDown={(event) => {
          const step = KEYBOARD_RESIZE_STEPS[event.key];
          if (step === undefined) return;
          event.preventDefault();
          onHeightChange(clampedDrawerHeight(height + step));
        }}
        className={cn(
          "absolute inset-x-0 -top-1 z-20 h-2.25 cursor-row-resize outline-none after:absolute after:inset-x-0",
          "after:top-1 after:h-px after:transition-colors hover:after:bg-ghost focus-visible:after:h-0.5",
          "focus-visible:after:bg-ring",
        )}
        onPointerDown={dragHandlers.onPointerDown}
        onPointerMove={dragHandlers.onPointerMove}
        onPointerUp={dragHandlers.onPointerUp}
        onPointerCancel={dragHandlers.onPointerUp}
      />
      <header className="flex h-10 shrink-0 items-center gap-1 ps-3 pe-2.5">
        <div role="group" aria-label="Terminals" className="flex min-w-0 items-center gap-0.5 overflow-x-auto p-0.5">
          {sessions.map((session) => (
            <TerminalTab key={session.id} session={session} isActive={session.id === active?.id} />
          ))}
        </div>
        <button type="button" className={ICON_BUTTON} aria-label="New terminal" title="New terminal" onClick={addTerminal}>
          <Plus />
        </button>
        <span className="min-w-0 flex-1" />
        <button type="button" className={ICON_BUTTON} aria-label="Hide terminal" title="Hide terminal ⌘J" onClick={onHide}>
          <X />
        </button>
      </header>
      {active ? (
        <TerminalViewport key={active.id} session={active} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-dim">
          <p className="font-semibold text-text">No terminal open</p>
          <p className="mt-0.5">Run commands in this chat's folder.</p>
          <button type="button" className={cn(OUTLINE_BUTTON, "mt-3.5")} onClick={addTerminal}>
            New terminal
          </button>
        </div>
      )}
    </section>
  );
}
