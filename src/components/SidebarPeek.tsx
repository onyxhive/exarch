import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { FeedItem, PermissionDecision, Task } from "../types";
import { cn, FOCUS_RING, Kbd, OUTLINE_BUTTON, PRIMARY_BUTTON } from "./ui";

export interface PeekActions {
  onDecide: (taskId: string, requestId: string, decision: PermissionDecision) => void;
  onAnswer: (taskId: string, requestId: string, answers: Record<string, string>) => void;
}

type PermissionRequest = Extract<FeedItem, { kind: "permission" }>;
type QuestionRequest = Extract<FeedItem, { kind: "question" }>;

interface SidebarPeekProps {
  task: Task;
  row: HTMLElement;
  sidebar: HTMLElement;
  byKey: boolean;
  actions: PeekActions;
  onOpen: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onClose: (returnFocus: boolean) => void;
}

const PEEK_FOCUSABLE = "button:not(:disabled), a[href], input, textarea, [tabindex]:not([tabindex=\"-1\"])";
const ARM_MS = 350;
const SIDEBAR_OFFSET = 6;
const EDGE_MARGIN = 8;
const BOTTOM_MARGIN = 12;
const ROW_LIFT = 4;

const ACTION_PHRASES: Record<string, string> = {
  run: "run a command",
  edit: "edit a file",
  write: "write a file",
  read: "read a file",
  fetch: "fetch a page",
  search: "search the code",
  list: "list files",
};

function actionPhrase(request: PermissionRequest): string {
  if (request.isShell) return ACTION_PHRASES.run;
  return ACTION_PHRASES[request.action] ?? request.action;
}

function pendingRequestOf(task: Task): PermissionRequest | QuestionRequest | null {
  return (
    task.feed.find(
      (item): item is PermissionRequest | QuestionRequest => item.kind === "permission" || item.kind === "question",
    ) ?? null
  );
}

function canAnswerInPeek(request: QuestionRequest): boolean {
  return request.questions.length === 1 && !request.questions[0].multiSelect && request.questions[0].options.length > 0;
}

const OPTION_BUTTON = cn(
  "flex w-full cursor-pointer flex-col gap-px rounded-menu-item px-1.5 py-2 text-left transition-colors duration-100",
  "hover:bg-pop-on focus-visible:bg-pop-on",
  FOCUS_RING,
);

export function SidebarPeek(props: SidebarPeekProps) {
  const { task, row, sidebar, byKey, actions } = props;
  const peekRef = useRef<HTMLDivElement>(null);
  const openedAt = useRef(Date.now());
  const [position, setPosition] = useState<{ left: number; top: number; origin: number } | null>(null);
  const request = pendingRequestOf(task);

  useLayoutEffect(() => {
    const peekElement = peekRef.current;
    if (!peekElement) return;
    const rowBox = row.getBoundingClientRect();
    const height = peekElement.offsetHeight;
    const top = Math.max(EDGE_MARGIN, Math.min(rowBox.top - ROW_LIFT, window.innerHeight - height - BOTTOM_MARGIN));
    setPosition({
      left: sidebar.getBoundingClientRect().right + SIDEBAR_OFFSET,
      top,
      origin: rowBox.top + rowBox.height / 2 - top,
    });
  }, [row, sidebar, request?.requestId, request?.kind]);

  useEffect(() => {
    function closeOnOutsidePress(event: PointerEvent) {
      const target = event.target as Node;
      if (peekRef.current?.contains(target) || row.contains(target)) return;
      props.onClose(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress, true);
  });

  useEffect(() => {
    if (!byKey) return;
    function closeWhenFocusLeaves(event: FocusEvent) {
      const target = event.target as Node;
      if (peekRef.current?.contains(target) || row.contains(target)) return;
      props.onClose(false);
    }
    document.addEventListener("focusin", closeWhenFocusLeaves);
    return () => document.removeEventListener("focusin", closeWhenFocusLeaves);
  });

  function isArmed(): boolean {
    return Date.now() - openedAt.current >= ARM_MS;
  }

  function decide(decision: PermissionDecision) {
    if (!request || request.kind !== "permission" || !isArmed()) return;
    actions.onDecide(task.id, request.requestId, decision);
    props.onClose(byKey);
  }

  function answer(label: string) {
    if (!request || request.kind !== "question" || !isArmed()) return;
    actions.onAnswer(task.id, request.requestId, { [request.questions[0].question]: label });
    props.onClose(byKey);
  }

  function isTabOffEnd(event: KeyboardEvent<HTMLDivElement>): boolean {
    if (event.key !== "Tab") return false;
    const focusables = [...(peekRef.current?.querySelectorAll<HTMLElement>(PEEK_FOCUSABLE) ?? [])];
    const edge = event.shiftKey ? focusables[0] : focusables.at(-1);
    return edge === undefined || edge === document.activeElement;
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      props.onClose(true);
      return;
    }
    if (event.key === "Enter" && event.metaKey && request?.kind === "permission") {
      event.preventDefault();
      decide("once");
      return;
    }
    const digit = Number(event.key);
    if (request?.kind === "question" && canAnswerInPeek(request) && digit >= 1 && digit <= 9) {
      const option = request.questions[0].options[digit - 1];
      if (option) {
        event.preventDefault();
        answer(option.label);
      }
      return;
    }
    if (event.key === "ArrowLeft" || isTabOffEnd(event)) {
      event.preventDefault();
      props.onClose(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = [...(peekRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : buttons.length - 1;
      buttons[(index + step) % buttons.length]?.focus();
      event.preventDefault();
    }
  }

  function renderPermission(permission: PermissionRequest) {
    return (
      <>
        <p className="px-3.5 text-sm leading-5 text-text">Needs your OK to {actionPhrase(permission)}</p>
        <pre
          className={cn(
            "mx-2 mt-2.5 max-h-40 overflow-auto rounded-[12px] bg-well px-3 py-2.5 font-mono text-[12.5px] leading-[19px]",
            "break-all whitespace-pre-wrap text-bright",
          )}
        >
          {permission.target}
        </pre>
        {permission.reason && <p className="px-3.5 pt-2.5 text-[13px] leading-[19px] text-soft">{permission.reason}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 p-2 pt-3">
          <button type="button" className={cn(OUTLINE_BUTTON, "h-8")} onClick={() => decide("deny")}>
            Decline
          </button>
          <button type="button" data-peek-allow className={cn(PRIMARY_BUTTON, "h-8")} onClick={() => decide("once")}>
            Allow
            {byKey && <Kbd className="text-ink/70">⌘↵</Kbd>}
          </button>
        </div>
      </>
    );
  }

  function renderQuestion(question: QuestionRequest) {
    const first = question.questions[0];
    if (!canAnswerInPeek(question)) {
      return (
        <>
          <p className="px-3.5 text-sm leading-5 text-text">
            {question.questions.length > 1 ? `Asked you ${question.questions.length} questions` : first?.question}
          </p>
          <div className="flex justify-end p-2 pt-3">
            <button type="button" className={cn(PRIMARY_BUTTON, "h-8")} onClick={props.onOpen}>
              Open the chat to answer
            </button>
          </div>
        </>
      );
    }
    return (
      <>
        <p className="px-3.5 text-sm leading-5 text-text">{first.question}</p>
        <div className="flex flex-col p-2 pt-1.5">
          {first.options.map((option, index) => (
            <button
              key={option.label}
              type="button"
              data-peek-option={index + 1}
              className={OPTION_BUTTON}
              onClick={() => answer(option.label)}
            >
              <span className="flex items-center gap-2 text-sm leading-5 font-semibold text-bright">
                {option.label}
                {byKey && <Kbd className="ms-auto">{index + 1}</Kbd>}
              </span>
              {option.description && option.description !== option.label && (
                <span className="text-[13px] leading-[18px] text-soft">{option.description}</span>
              )}
            </button>
          ))}
        </div>
      </>
    );
  }

  function renderBody() {
    if (request?.kind === "permission") return renderPermission(request);
    if (request?.kind === "question") return renderQuestion(request);
    return (
      <div className="flex items-center justify-between gap-3 p-2 ps-3.5 pt-1.5">
        <span className="text-[13px] text-soft">Loading the request</span>
        <button type="button" className={cn(OUTLINE_BUTTON, "h-8")} onClick={props.onOpen}>
          Open chat
        </button>
      </div>
    );
  }

  return createPortal(
    <div
      ref={peekRef}
      data-sidebar-peek
      role="dialog"
      aria-label={task.title}
      onKeyDown={handleKey}
      onPointerEnter={props.onPointerEnter}
      onPointerLeave={props.onPointerLeave}
      style={
        position
          ? { left: position.left, top: position.top, transformOrigin: `0 ${position.origin}px` }
          : { left: 0, top: 0, visibility: "hidden" }
      }
      className={cn(
        "surface-pop fixed z-50 w-[min(372px,calc(100vw-280px))] max-h-[calc(100dvh-40px)] overflow-auto pt-[13px]",
        "rounded-[18px] transition-[opacity,scale] duration-200 ease-fluid starting:scale-[.94] starting:opacity-0",
        "motion-reduce:transition-opacity motion-reduce:starting:scale-100",
      )}
    >
      <h2 className="truncate px-3.5 pb-px text-sm leading-5 font-semibold text-bright">{task.title}</h2>
      {renderBody()}
    </div>,
    document.body,
  );
}
