import { memo, useMemo, useState, type ReactNode } from "react";
import { CircleStop, CornerDownLeft } from "lucide-react";
import remarkGfm from "remark-gfm";
import { remarkMentions } from "../remarkMentions";
import type { FeedItem, ImageAttachment } from "../types";
import { ChatMediaContext } from "../useChatMedia";
import { TurnAgents } from "./ActivityTray";
import { CopyButton } from "./CopyButton";
import { ImageThumbnail } from "./ImageThumbnail";
import { Markdown } from "./Markdown";
import { useMentionTargets } from "./MentionText";
import { cn } from "./ui";
import type { SubagentEntry } from "./useSubagentEntries";
import { WorkGroup } from "./WorkLog";

interface FeedItemViewProps {
  chatId: string;
  item: FeedItem;
  liveStepId: string | null;
  workedSeconds: number | null;
  isTurnReply: boolean;
  turnAgents?: SubagentEntry[];
  onSendToMain?: (text: string) => void;
}

type AgentItem = Extract<FeedItem, { kind: "agent" }>;

const MAX_COLLAPSED_USER_MESSAGE_LINES = 8;
const MAX_COLLAPSED_USER_MESSAGE_LENGTH = 600;
const COLLAPSED_USER_MESSAGE_FADE_MASK = "linear-gradient(to bottom, black calc(100% - 1.75rem), transparent)";
const COPY_MESSAGE_LABEL = "Copy message";
const SEND_TO_MAIN_LABEL = "Send to main";

const ACTIONS_REVEAL = cn(
  "items-center text-xs tabular-nums opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100",
  "focus-within:opacity-100",
);

const GHOST_MUTED_XS_BUTTON = cn(
  "-ml-1 inline-flex h-6 shrink-0 cursor-pointer items-center justify-center rounded-full px-2 text-xs",
  "font-medium text-soft outline-none hover:bg-press hover:text-bright",
  "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);

function shouldCollapseUserMessage(text: string): boolean {
  return (
    text.length > MAX_COLLAPSED_USER_MESSAGE_LENGTH || text.split("\n").length > MAX_COLLAPSED_USER_MESSAGE_LINES
  );
}

function Timestamp({ time }: { time: string }) {
  if (!time) return null;
  return <p className="text-xs text-dim tabular-nums">{time}</p>;
}

function UserMessageBody({ text }: { text: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const canCollapse = shouldCollapseUserMessage(text);
  const isCollapsed = canCollapse && !isExpanded;
  const mentionTargets = useMentionTargets();
  const plugins = useMemo(() => [remarkGfm, () => remarkMentions(mentionTargets)], [mentionTargets]);
  const fade = isCollapsed
    ? { WebkitMaskImage: COLLAPSED_USER_MESSAGE_FADE_MASK, maskImage: COLLAPSED_USER_MESSAGE_FADE_MASK }
    : undefined;
  return (
    <div>
      <div className={cn("relative", isCollapsed && "max-h-44 overflow-hidden")} style={fade}>
        <Markdown
          source={text}
          className="chat-markdown-line-breaks chat-markdown-flush feed-bubble text-bright"
          remarkPlugins={plugins}
        />
      </div>
      {canCollapse && (
        <div className="mt-1.5 flex items-center justify-end gap-2">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded(!isExpanded)}
            className={GHOST_MUTED_XS_BUTTON}
          >
            {isExpanded ? "Show less" : "Show full message"}
          </button>
        </div>
      )}
    </div>
  );
}

interface UserMessageProps {
  text: string;
  time: string;
  images: ImageAttachment[];
}

function UserMessage({ text, time, images }: UserMessageProps) {
  return (
    <div className="group mt-1 flex flex-col items-end gap-1 pb-2 [&:not(:first-child)]:mt-6.5">
      {images.length > 0 && (
        <div className="flex max-w-[86%] flex-wrap justify-end gap-1.5">
          {images.map((image, index) => (
            <ImageThumbnail key={index} image={image} className="size-28 rounded-xl" />
          ))}
        </div>
      )}
      {text && (
        <div
          className={cn(
            "relative max-w-[86%] min-w-0 rounded-[19px_19px_7px_19px] bg-bubble px-[15px] pt-[9px] pb-[10px]",
            "text-bright dark:shadow-lift-1",
          )}
        >
          <h2 className="sr-only">You</h2>
          <UserMessageBody text={text} />
        </div>
      )}
      <div className={cn("flex w-full max-w-[86%] justify-end pe-1 group-hover:opacity-100", ACTIONS_REVEAL)}>
        <div className="flex shrink-0 items-center justify-end gap-x-2 gap-y-0.5">
          <Timestamp time={time} />
          <div className="flex items-center gap-0.5">
            <CopyButton text={text} label={COPY_MESSAGE_LABEL} variant="message" />
          </div>
        </div>
      </div>
    </div>
  );
}

interface AssistantMessageProps {
  chatId: string;
  item: AgentItem;
  isTurnReply: boolean;
  onSendToMain?: (text: string) => void;
}

function AssistantMessageMeta({ item, onSendToMain }: Omit<AssistantMessageProps, "chatId" | "isTurnReply">) {
  return (
    <div className={cn("mt-1.5 flex gap-2 group-hover/assistant:opacity-100", ACTIONS_REVEAL)}>
      <CopyButton text={item.markdown} label={COPY_MESSAGE_LABEL} variant="message" />
      {onSendToMain && (
        <button
          type="button"
          title="Add this reply to the main chat's message"
          className={GHOST_MUTED_XS_BUTTON}
          onClick={() => onSendToMain(item.markdown)}
        >
          <CornerDownLeft aria-hidden className="me-1 size-3" />
          {SEND_TO_MAIN_LABEL}
        </button>
      )}
      <Timestamp time={item.time} />
    </div>
  );
}

function AssistantMessage({ chatId, item, isTurnReply, onSendToMain }: AssistantMessageProps) {
  const showsMeta = isTurnReply && item.isFinal;
  return (
    <div className={cn("group/assistant pt-3.5", showsMeta ? "pb-2" : "pb-1")}>
      <div className="relative min-w-0">
        <h2 className="sr-only">Agent</h2>
        <ChatMediaContext value={chatId}>
          <Markdown source={item.markdown} isStreaming={!item.isFinal} className="feed-prose" />
        </ChatMediaContext>
        {showsMeta && <AssistantMessageMeta item={item} onSendToMain={onSendToMain} />}
      </div>
    </div>
  );
}

function SystemDivider({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div role="note" className="flex items-center gap-3 pt-4 pb-2 text-[13px] text-dim">
      <span aria-hidden="true" className="h-px flex-1 bg-line-2" />
      <span className="flex max-w-[80%] min-w-0 items-center gap-1.5 truncate" title={title}>
        {children}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-line-2" />
    </div>
  );
}

function InterruptedDivider() {
  return (
    <SystemDivider title="Run interrupted · Stopped by user">
      <CircleStop aria-hidden strokeWidth={1.5} className="size-3.5 shrink-0" />
      <span className="text-soft">Run interrupted</span>
      <span aria-hidden="true">·</span>
      <span>Stopped by user</span>
    </SystemDivider>
  );
}

export const FeedItemView = memo(function FeedItemView(props: FeedItemViewProps) {
  const { chatId, item, liveStepId, workedSeconds, isTurnReply, turnAgents, onSendToMain } = props;
  switch (item.kind) {
    case "user":
      return <UserMessage text={item.text} time={item.time} images={item.images ?? []} />;
    case "agent":
      return <AssistantMessage chatId={chatId} item={item} isTurnReply={isTurnReply} onSendToMain={onSendToMain} />;
    case "steps":
      return (
        <WorkGroup
          steps={item.steps}
          workedSeconds={workedSeconds}
          liveStepId={liveStepId}
          agents={turnAgents && <TurnAgents agents={turnAgents} />}
        />
      );
    case "note":
      return (
        <SystemDivider title={item.text}>
          <span className="truncate">{item.text}</span>
        </SystemDivider>
      );
    case "interrupted":
      return <InterruptedDivider />;
    case "question":
    case "permission":
    case "subagent":
    case "turnEnd":
      return null;
  }
});
