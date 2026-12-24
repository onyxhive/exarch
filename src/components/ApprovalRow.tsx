import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { FeedItem, PermissionDecision, RuleChoice, RuleScope } from "../types";
import { useShortPaths } from "./projectPaths";
import { isSidebarKey } from "./sidebarKeys";
import { cn, INLINE_BUTTON, Kbd, MENU_ITEM, MENU_POPUP, OUTLINE_BUTTON, PRIMARY_BUTTON } from "./ui";
import { usePopup } from "./usePopup";

type PermissionRequest = Extract<FeedItem, { kind: "permission" }>;
type Decide = (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) => void;

interface ApprovalProps {
  request: PermissionRequest;
  isShortcutTarget: boolean;
  onDecide: Decide;
}

const MAIN_AGENT = "main agent";
const ASK_PADDING = "px-3 pt-3.5";
const ASK_DOT = "size-1.5 shrink-0 rounded-full bg-call";
const DECISION_BUTTON = "h-8 gap-2 px-3.5";

const ACTION_PHRASES: Record<string, string> = {
  run: "to run a command",
  edit: "to edit a file",
  write: "to write a file",
  read: "to read a file",
  search: "to search the code",
  list: "to list files",
  fetch: "to fetch a page",
  "search the web for": "to search the web",
  start: "to start a task",
  update: "to update the plan",
};

function actionPhraseOf(action: string): string {
  return ACTION_PHRASES[action] ?? `to ${action}`;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
}

function decisionForKey(event: KeyboardEvent): PermissionDecision | null {
  if (event.key === "Enter" && event.metaKey) return event.altKey ? "always" : "once";
  if (event.key === "Escape" && !isTyping(event.target)) return "deny";
  return null;
}

function useApprovalShortcuts(requestId: string, isShortcutTarget: boolean, onDecide: Decide) {
  useEffect(() => {
    if (!isShortcutTarget) return;
    function decideByShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || isSidebarKey(event)) return;
      const decision = decisionForKey(event);
      if (!decision) return;
      event.preventDefault();
      onDecide(requestId, decision);
    }
    window.addEventListener("keydown", decideByShortcut);
    return () => window.removeEventListener("keydown", decideByShortcut);
  }, [isShortcutTarget, onDecide, requestId]);
}

function AskHeading({ request }: { request: PermissionRequest }) {
  const isSubagent = request.requester !== MAIN_AGENT;
  return (
    <div className="flex min-w-0 items-center gap-2 px-1.5 text-sm text-soft">
      <span aria-hidden="true" className={ASK_DOT} />
      <span className="min-w-0 truncate">
        <b className="font-semibold text-bright">Needs your OK</b> {actionPhraseOf(request.action)}
        {isSubagent && <span> · {request.requester}</span>}
      </span>
    </div>
  );
}

function CommandBlock({ command, isShell }: { command: string; isShell: boolean }) {
  const codeRef = useRef<HTMLPreElement>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useLayoutEffect(() => {
    const code = codeRef.current;
    if (code && !isExpanded) setIsOverflowing(code.scrollHeight > code.clientHeight);
  }, [command, isExpanded]);

  return (
    <div className="mt-[11px] rounded-[13px] bg-well shadow-[inset_0_0_0_1px_var(--line-2)] dark:shadow-none">
      <pre
        ref={codeRef}
        aria-label={isShell ? "Command" : "Target"}
        className={cn(
          "overflow-hidden px-3.5 py-[11px] font-mono text-[13px] leading-5 tracking-[0.01em] whitespace-pre-wrap",
          "text-bright select-text [overflow-wrap:anywhere]",
          !isExpanded && "max-h-[7.5rem]",
        )}
      >
        {command}
      </pre>
      {(isOverflowing || isExpanded) && (
        <button
          type="button"
          aria-expanded={isExpanded}
          className={cn(INLINE_BUTTON, "px-3.5 pb-2.5 text-xs text-soft hover:text-bright")}
          onClick={() => setIsExpanded(!isExpanded)}
        >
          {isExpanded ? "Show less" : "Show full command"}
        </button>
      )}
    </div>
  );
}

interface MoreAllowOptionsProps {
  suggestions: RuleChoice[];
  hasShortcutHint: boolean;
  onAllowRule: (scope: RuleScope) => void;
}

function MoreAllowOptions({ suggestions, hasShortcutHint, onAllowRule }: MoreAllowOptionsProps) {
  const popup = usePopup<HTMLSpanElement>();
  return (
    <span ref={popup.rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-label="More ways to allow"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        className={cn(PRIMARY_BUTTON, "size-8 rounded-l-lg px-0")}
        onClick={popup.toggle}
      >
        <ChevronDown aria-hidden strokeWidth={2.2} />
      </button>
      {popup.isOpen && (
        <div role="menu" className={cn(MENU_POPUP, "absolute right-0 bottom-full mb-1.5 w-max max-w-95")}>
          {suggestions.map((suggestion) => (
            <button
              key={suggestion.value}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => onAllowRule(suggestion.value)}
            >
              <span className="min-w-0 flex-1 whitespace-normal">{suggestion.label}</span>
              {hasShortcutHint && suggestion.value === "session" && <Kbd>⌥⌘↵</Kbd>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function DecisionButtons({ request, isShortcutTarget, onDecide }: ApprovalProps) {
  const decide = (decision: PermissionDecision) => () => onDecide(request.requestId, decision);
  const hasMore = request.suggestions.length > 0;
  return (
    <div className="flex shrink-0 items-center gap-2">
      <button type="button" className={cn(OUTLINE_BUTTON, DECISION_BUTTON)} onClick={decide("deny")}>
        Decline
        {isShortcutTarget && <Kbd className="text-inherit opacity-70">Esc</Kbd>}
      </button>
      <span className="flex items-center gap-[3px]">
        <button
          type="button"
          className={cn(PRIMARY_BUTTON, DECISION_BUTTON, hasMore && "rounded-r-lg")}
          onClick={decide("once")}
        >
          Allow
          {isShortcutTarget && <Kbd className="text-inherit opacity-70">⌘↵</Kbd>}
        </button>
        {hasMore && (
          <MoreAllowOptions
            suggestions={request.suggestions}
            hasShortcutHint={isShortcutTarget}
            onAllowRule={(scope) => onDecide(request.requestId, "always", scope)}
          />
        )}
      </span>
    </div>
  );
}

function ApprovalCard(props: ApprovalProps) {
  const { request, isShortcutTarget, onDecide } = props;
  const shortPaths = useShortPaths();
  useApprovalShortcuts(request.requestId, isShortcutTarget, onDecide);

  return (
    <section aria-label="Permission request" className={ASK_PADDING}>
      <AskHeading request={request} />
      <CommandBlock command={shortPaths(request.target)} isShell={request.isShell} />
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 pb-3 pl-1.5">
        <p className="min-w-0 flex-1 basis-60 text-soft select-text">{shortPaths(request.reason)}</p>
        <DecisionButtons {...props} />
      </div>
    </section>
  );
}

function GroupedApproval(props: ApprovalProps) {
  const { request, isShortcutTarget, onDecide } = props;
  const shortPaths = useShortPaths();
  useApprovalShortcuts(request.requestId, isShortcutTarget, onDecide);

  return (
    <li aria-label="Permission request" className="border-t border-line-2 py-3 first:border-t-0">
      <AskHeading request={request} />
      <CommandBlock command={shortPaths(request.target)} isShell={request.isShell} />
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 pl-1.5">
        <p className="min-w-0 flex-1 basis-60 text-soft select-text">{shortPaths(request.reason)}</p>
        <DecisionButtons {...props} />
      </div>
    </li>
  );
}

interface ApprovalGroupProps {
  requests: PermissionRequest[];
  shortcutRequestId: string | null;
  onDecide: Decide;
}

export function ApprovalGroup({ requests, shortcutRequestId, onDecide }: ApprovalGroupProps) {
  if (requests.length === 1) {
    const [request] = requests;
    const isShortcutTarget = request.requestId === shortcutRequestId;
    return <ApprovalCard request={request} isShortcutTarget={isShortcutTarget} onDecide={onDecide} />;
  }
  const decideAll = (decision: PermissionDecision) => () =>
    requests.forEach((request) => onDecide(request.requestId, decision));

  return (
    <section aria-label="Permission requests" className={ASK_PADDING}>
      <div className="flex min-w-0 items-center gap-2 px-1.5 text-sm text-soft">
        <span aria-hidden="true" className={ASK_DOT} />
        <span className="min-w-0 flex-1 truncate">
          <b className="font-semibold text-bright">{requests.length} requests</b> need your OK
        </span>
        <button type="button" className={cn(OUTLINE_BUTTON, "h-7 px-3 text-[13px]")} onClick={decideAll("deny")}>
          Decline all
        </button>
        <button type="button" className={cn(PRIMARY_BUTTON, "h-7 px-3 text-[13px]")} onClick={decideAll("once")}>
          Allow all
        </button>
      </div>
      <ul className="mt-1 max-h-[min(22rem,40vh)] overflow-y-auto pb-1">
        {requests.map((request) => (
          <GroupedApproval
            key={request.requestId}
            request={request}
            isShortcutTarget={request.requestId === shortcutRequestId}
            onDecide={onDecide}
          />
        ))}
      </ul>
    </section>
  );
}
