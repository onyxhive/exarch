import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, CornerDownLeft, Eye, Plus, X } from "lucide-react";
import { api } from "../api";
import { appendBlockToComposer } from "../composerInsertions";
import { clockTime } from "../tasks";
import type { Chat, ImageAttachment, PermissionDecision, RuleScope, Task } from "../types";
import { suggestionSources, useCapabilities } from "../useCapabilities";
import { useProjectFiles } from "../useProjectFiles";
import type { SideChats } from "../useSideChats";
import { ChatView, SIDE_CHAT_PLACEHOLDER, type ChatActions } from "./ChatView";
import { Composer } from "./Composer";
import { OptionCheck } from "./ComposerControls";
import { cn, FOCUS_RING, ICON_BUTTON, INLINE_BUTTON, MENU_ITEM, MENU_POPUP, MenuSeparator } from "./ui";
import { usePopup } from "./usePopup";

export interface SideChatRuntime {
  send: (chatId: string, text: string, images: ImageAttachment[]) => Promise<boolean>;
  decide: (chatId: string, requestId: string, decision: PermissionDecision, suggestion?: RuleScope) => void;
  answer: (chatId: string, requestId: string, answers: Record<string, string>) => void;
  stop: (chatId: string) => void;
  loadHistory: (chatId: string) => Promise<void>;
}

interface SideChatPanelProps {
  parent: Task;
  sideTask: Task | null;
  sideChats: SideChats;
  runtime: SideChatRuntime;
  projectPath: string | null;
  isRightmost: boolean;
  onClose: () => void;
}

type Summary = { sideChatId: string; phase: "loading" } | { sideChatId: string; phase: "failed"; message: string };

const FROM_SIDE_CHAT = "From a side chat:";
const READ_ONLY_HINT = "Read-only: it can read files but not edit them";
const ASK_FIRST = "Ask something first";
const SEND_TO_MAIN = "Send to main";
const SEND_TO_MAIN_HINT = "Write a short summary into the main chat's message";
const MENU_ITEM_SELECTOR = '[role^="menuitem"]';

const SEND_BUTTON = cn(
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-control px-3 text-[13px]",
  "font-semibold whitespace-nowrap text-bright transition-[background-color,transform,opacity] duration-150",
  "ease-fluid hover:bg-control-on active:scale-96 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-soft",
  "aria-disabled:cursor-default aria-disabled:opacity-45 aria-disabled:hover:bg-control",
  "aria-disabled:active:scale-100",
  FOCUS_RING,
);

const HISTORY_BUTTON = cn(
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full ps-2.5 pe-2 text-[13px] font-medium",
  "text-soft transition-colors duration-150 hover:bg-press hover:text-bright aria-expanded:bg-press",
  "aria-expanded:text-bright [&_svg]:size-3.5",
  FOCUS_RING,
);

function framedForMain(text: string): string {
  return `${FROM_SIDE_CHAT}\n${text.trim()}`;
}

function isSameDay(first: Date, second: Date): boolean {
  return first.toDateString() === second.toDateString();
}

function startedLabel(sideChat: Chat): string {
  const startedAt = new Date(sideChat.createdAt);
  const time = clockTime(startedAt);
  if (isSameDay(startedAt, new Date())) return `Today, ${time}`;
  return `${startedAt.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

function hasAskedAnything(task: Task | null): boolean {
  return task?.feed.some((item) => item.kind === "user") ?? false;
}

function moveMenuFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)];
  const current = items.indexOf(document.activeElement as HTMLElement);
  items[(current + step + items.length) % items.length]?.focus();
}

interface HistoryMenuProps {
  popup: ReturnType<typeof usePopup<HTMLDivElement>>;
  sideChats: SideChats;
}

function HistoryMenu({ popup, sideChats }: HistoryMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const activeId = sideChats.activeSideChat?.id ?? null;

  useEffect(() => {
    if (popup.isOpen) menuRef.current?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus();
  }, [popup.isOpen]);

  function pick(action: () => void) {
    action();
    popup.close();
  }

  if (sideChats.sideChats.length === 0) return null;
  return (
    <div className="relative" ref={popup.rootRef}>
      <button type="button" aria-haspopup="menu" aria-expanded={popup.isOpen} className={HISTORY_BUTTON} onClick={popup.toggle}>
        Side chats ({sideChats.sideChats.length})
        <ChevronDown aria-hidden strokeWidth={2} />
      </button>
      {popup.isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Side chats"
          onKeyDown={moveMenuFocus}
          className={cn(
            MENU_POPUP,
            "absolute top-full left-0 mt-1 w-60 origin-top-left",
            "transition-[opacity,scale] duration-190 ease-fluid starting:scale-97 starting:opacity-0",
            "motion-reduce:transition-none",
          )}
        >
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => pick(sideChats.startNew)}>
            <Plus aria-hidden />
            New side chat
          </button>
          <MenuSeparator />
          <div className="max-h-72 overflow-y-auto">
            {sideChats.sideChats.map((sideChat) => (
              <button
                key={sideChat.id}
                type="button"
                role="menuitemradio"
                aria-checked={sideChat.id === activeId}
                className={MENU_ITEM}
                onClick={() => pick(() => sideChats.show(sideChat.id))}
              >
                <span className="min-w-0 flex-1 truncate tabular-nums">{startedLabel(sideChat)}</span>
                <span className="shrink-0 text-[12.5px] font-normal text-soft">
                  {sideChat.state === "done" ? "Closed" : "Open"}
                </span>
                <OptionCheck isSelected={sideChat.id === activeId} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface SideChatStartProps {
  parent: Task;
  sideChats: SideChats;
  runtime: SideChatRuntime;
}

function SideChatStart({ parent, sideChats, runtime }: SideChatStartProps) {
  const { capabilities } = useCapabilities(parent.command, parent.projectId);
  const files = useProjectFiles({ chat: parent.id });
  const sources = useMemo(() => suggestionSources(capabilities, files), [capabilities, files]);
  const [problem, setProblem] = useState<string | null>(null);

  async function start(text: string, images: ImageAttachment[]): Promise<boolean> {
    setProblem(null);
    let created: Chat | null = null;
    try {
      created = await sideChats.create();
      if (!created) return false;
      await runtime.loadHistory(created.id);
      const isSent = await runtime.send(created.id, text, images);
      if (isSent) sideChats.show(created.id);
      else sideChats.discard(created);
      return isSent;
    } catch (error) {
      if (created) sideChats.discard(created);
      setProblem(String(error));
      return false;
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-y-auto px-5 pb-5">
        <p className="font-semibold text-text">Ask on the side</p>
        <p className="text-pretty break-words text-soft">
          This chat already knows everything in <span className="text-text">{parent.title}</span>. The main chat
          keeps going, and nothing goes back to it unless you send it.
        </p>
        {problem && (
          <p role="alert" className="mt-2 text-pretty text-bad">
            Couldn’t open a side chat: {problem}
          </p>
        )}
      </div>
      <div className="shrink-0 px-5 pb-4">
        <Composer
          draftKey={`side-chat.${parent.id}`}
          variant="reply"
          placeholder={SIDE_CHAT_PLACEHOLDER}
          suggestionSources={sources}
          onSubmit={start}
        />
      </div>
    </div>
  );
}

function sideChatActionsFor(sideChatId: string, runtime: SideChatRuntime): ChatActions {
  const ignore = () => undefined;
  return {
    onReply: (text, images) => runtime.send(sideChatId, text, images),
    onDecide: (requestId, decision, suggestion) => runtime.decide(sideChatId, requestId, decision, suggestion),
    onAnswer: (requestId, answers) => runtime.answer(sideChatId, requestId, answers),
    onStop: () => runtime.stop(sideChatId),
    onChangeChoice: ignore,
    onChangePermissionMode: ignore,
    onChangeFastMode: ignore,
    onChangeUltracode: ignore,
    onChangeAgent: ignore,
    onToggleSubagentTray: ignore,
  };
}

function SummaryNotice({ summary, onRetry }: { summary: Summary; onRetry: () => void }) {
  if (summary.phase === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 px-5 pb-2 text-[12.5px] text-soft">
        <span aria-hidden className="spinner-ring" />
        Writing a short summary for the main chat. This takes a few seconds.
      </p>
    );
  }
  return (
    <div role="alert" className="mx-4 mb-2 rounded-xl bg-bad-bg px-3 py-2 text-[12.5px] text-bad">
      <p className="text-pretty break-words">Couldn’t write the summary: {summary.message}</p>
      <button type="button" className={cn(INLINE_BUTTON, "mt-1")} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function SideChatPanel(props: SideChatPanelProps) {
  const { parent, sideTask, sideChats, runtime, projectPath, isRightmost, onClose } = props;
  const history = usePopup<HTMLDivElement>();
  const asideRef = useRef<HTMLElement>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = sideTask?.id ?? null;
  const shownSummary = summary && summary.sideChatId === sideTask?.id ? summary : null;
  const isSummarizing = shownSummary?.phase === "loading";
  const sendBlockedReason = hasAskedAnything(sideTask) ? null : ASK_FIRST;
  const sideTaskId = sideTask?.id;

  useEffect(() => {
    if (sideTaskId) void runtime.loadHistory(sideTaskId);
  }, [sideTaskId]);

  useEffect(() => () => void (activeIdRef.current = null), []);

  const sendReplyToMain = useCallback(
    (text: string) => appendBlockToComposer(parent.id, framedForMain(text)),
    [parent.id],
  );
  const sideChatOptions = useMemo(() => ({ onSendReplyToMain: sendReplyToMain }), [sendReplyToMain]);

  async function sendSummaryToMain() {
    if (!sideTask || sendBlockedReason || isSummarizing) return;
    const sideChatId = sideTask.id;
    setSummary({ sideChatId, phase: "loading" });
    try {
      const text = await api.summarizeSideChat(sideChatId);
      if (activeIdRef.current !== sideChatId) {
        setSummary((current) => (current?.sideChatId === sideChatId ? null : current));
        return;
      }
      onClose();
      appendBlockToComposer(parent.id, framedForMain(text));
    } catch (error) {
      setSummary({ sideChatId, phase: "failed", message: String(error) });
    }
  }

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || history.isOpen) return;
    event.preventDefault();
    const draft = asideRef.current?.querySelector("textarea")?.value ?? "";
    if (draft.trim() === "") {
      onClose();
      return;
    }
    if (event.target instanceof HTMLTextAreaElement) asideRef.current?.focus();
  }

  return (
    <aside
      ref={asideRef}
      aria-label="Side chat"
      tabIndex={-1}
      onKeyDown={closeOnEscape}
      className={cn(
        "flex h-full outline-none w-(--side-chat-width) min-w-0 shrink-0 flex-col overflow-hidden border-l border-line bg-main",
        "text-[13.5px] leading-[19px] transition-[translate,opacity] duration-240 ease-fluid",
        "starting:translate-x-3 starting:opacity-0 motion-reduce:transition-none",
      )}
    >
      <header
        data-tauri-drag-region
        className={cn("flex h-(--topbar-height) shrink-0 items-center gap-1.5 ps-5", isRightmost ? "pe-36" : "pe-3")}
      >
        <h2 className="shrink-0 text-sm font-semibold text-bright">Side chat</h2>
        <HistoryMenu popup={history} sideChats={sideChats} />
        <span data-tauri-drag-region className="h-full min-w-0 flex-1" />
      </header>
      <div className="flex h-9 shrink-0 items-center gap-2 ps-5 pe-2.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-soft" title={READ_ONLY_HINT}>
          <Eye aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
          <span className="truncate">{READ_ONLY_HINT}</span>
        </p>
        {sideTask && (
          <button
            type="button"
            aria-disabled={sendBlockedReason || isSummarizing ? true : undefined}
            aria-busy={isSummarizing || undefined}
            title={sendBlockedReason ?? SEND_TO_MAIN_HINT}
            className={SEND_BUTTON}
            onClick={() => void sendSummaryToMain()}
          >
            {isSummarizing ? <span aria-hidden className="spinner-ring" /> : <CornerDownLeft aria-hidden />}
            {isSummarizing ? "Summarizing…" : SEND_TO_MAIN}
          </button>
        )}
        <button type="button" aria-label="Close side chat" title="Close side chat" className={ICON_BUTTON} onClick={onClose}>
          <X />
        </button>
      </div>
      {shownSummary && <SummaryNotice summary={shownSummary} onRetry={() => void sendSummaryToMain()} />}
      <div className="flex min-h-0 flex-1 flex-col">
        {sideTask ? (
          <ChatView
            key={sideTask.id}
            task={sideTask}
            projectPath={projectPath}
            isSubagentTrayCollapsed
            actions={sideChatActionsFor(sideTask.id, runtime)}
            sideChat={sideChatOptions}
          />
        ) : (
          <SideChatStart key={parent.id} parent={parent} sideChats={sideChats} runtime={runtime} />
        )}
      </div>
    </aside>
  );
}
