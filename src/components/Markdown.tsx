import { useContext, type ComponentProps } from "react";
import ReactMarkdown, { type Components, type ExtraProps, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { mediaKindOf, mediaPathOf } from "../chatMedia";
import { ChatMediaContext } from "../useChatMedia";
import { ChatMedia, UnsupportedMedia } from "./ChatMedia";
import { MarkdownCodeBlock, StreamingMarkdownContext } from "./MarkdownCodeBlock";
import { cn } from "./ui";

const REMARK_PLUGINS = [remarkGfm];
function MarkdownTable({ children }: ComponentProps<"table">) {
  return (
    <div className="chat-markdown-table">
      <table>{children}</table>
    </div>
  );
}

type MarkdownNode = NonNullable<ExtraProps["node"]>;

function localPathOf(src: unknown): string | null {
  return typeof src === "string" ? mediaPathOf(src) : null;
}

function isShowableFile(src: unknown): boolean {
  const path = localPathOf(src);
  return path !== null && mediaKindOf(path) !== null;
}

function containsLocalMedia(node: MarkdownNode): boolean {
  return node.children.some((child) => {
    if (child.type !== "element") return false;
    return (child.tagName === "img" && localPathOf(child.properties.src) !== null) || containsLocalMedia(child);
  });
}

function useShowsMedia(node: MarkdownNode | undefined): boolean {
  const isMediaShown = useContext(ChatMediaContext) !== null;
  return isMediaShown && node !== undefined && containsLocalMedia(node);
}

function MarkdownImage({ node: _node, ...props }: ComponentProps<"img"> & ExtraProps) {
  const isMediaShown = useContext(ChatMediaContext) !== null;
  const path = isMediaShown ? localPathOf(props.src) : null;
  if (path === null) return <img {...props} />;
  const kind = mediaKindOf(path);
  const caption = props.alt ?? "";
  if (kind === null) return <UnsupportedMedia path={path} caption={caption} />;
  return <ChatMedia key={path} path={path} kind={kind} caption={caption} />;
}

function MarkdownParagraph({ node, ...props }: ComponentProps<"p"> & ExtraProps) {
  if (!useShowsMedia(node)) return <p {...props} />;
  return <div className="chat-markdown-paragraph">{props.children}</div>;
}

function MarkdownLink({ node, children, ...props }: ComponentProps<"a"> & ExtraProps) {
  if (!useShowsMedia(node)) return <a {...props}>{children}</a>;
  const leadsElsewhere = !isShowableFile(props.href);
  return (
    <>
      {children}
      {leadsElsewhere && <a {...props}>{props.href}</a>}
    </>
  );
}

const COMPONENTS: Components = {
  pre: MarkdownCodeBlock,
  table: MarkdownTable,
  img: MarkdownImage,
  p: MarkdownParagraph,
  a: MarkdownLink,
};

interface MarkdownProps {
  source: string;
  isStreaming?: boolean;
  className?: string;
  remarkPlugins?: Options["remarkPlugins"];
}

export function Markdown({ source, isStreaming = false, className, remarkPlugins = REMARK_PLUGINS }: MarkdownProps) {
  return (
    <div
      data-streaming={isStreaming ? "" : undefined}
      className={cn(
        "chat-markdown w-full min-w-0 text-sm leading-relaxed text-text/90 [overflow-wrap:anywhere]",
        className,
      )}
    >
      <StreamingMarkdownContext value={isStreaming ? source : null}>
        <ReactMarkdown remarkPlugins={remarkPlugins} components={COMPONENTS}>
          {source}
        </ReactMarkdown>
      </StreamingMarkdownContext>
    </div>
  );
}
