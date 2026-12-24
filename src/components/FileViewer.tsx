import { useEffect, useState } from "react";
import { AtSign, Check, Copy, SquareArrowOutUpRight, X } from "lucide-react";
import { highlightedHtml, languageOf } from "../highlight";
import type { FileContent } from "../workbenchApi";
import { cn, FOCUS_RING, ICON_BUTTON } from "./ui";
import { useCopyToClipboard } from "./useCopyToClipboard";

const SOURCE_TONES = cn(
  "[&_:is(.hljs-keyword,.hljs-selector-tag,.hljs-built_in,.hljs-literal)]:font-semibold",
  "[&_:is(.hljs-keyword,.hljs-selector-tag,.hljs-built_in,.hljs-literal)]:text-bright",
  "[&_:is(.hljs-string,.hljs-regexp,.hljs-template-tag,.hljs-addition)]:text-(--syn-s)",
  "[&_:is(.hljs-number,.hljs-variable.constant_)]:text-(--syn-n)",
  "[&_:is(.hljs-comment,.hljs-quote,.hljs-deletion)]:text-dim",
);

export interface FileViewerActions {
  onMention: (path: string) => void;
  onOpenInEditor: (() => void) | null;
  onClose: () => void;
}

interface FileViewerProps {
  path: string;
  content: FileContent | null;
  error: string | null;
  editorName: string | null;
  actions: FileViewerActions;
}

function useHighlightedHtml(text: string, path: string): string | null {
  const [html, setHtml] = useState<{ text: string; value: string | null } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    highlightedHtml(text, languageOf(path)).then(
      (value) => isCurrent && setHtml({ text, value }),
      () => isCurrent && setHtml({ text, value: null }),
    );
    return () => {
      isCurrent = false;
    };
  }, [text, path]);

  return html?.text === text ? html.value : null;
}

function SourceText({ text, path }: { text: string; path: string }) {
  const html = useHighlightedHtml(text, path);
  return (
    <pre
      tabIndex={0}
      role="region"
      aria-label={path}
      className={cn(
        "min-h-0 flex-1 overflow-auto px-4 pb-4 font-mono text-[12.5px] leading-5 text-(--code)",
        SOURCE_TONES,
        FOCUS_RING,
      )}
    >
      {html === null ? <code>{text}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />}
    </pre>
  );
}

function ViewerBody({ content, error, path }: Pick<FileViewerProps, "content" | "error" | "path">) {
  if (error) return <p className="px-4 text-xs text-bad-read">{error}</p>;
  if (!content) return <p className="px-4 text-xs text-dim">Loading the file…</p>;
  if (content.text === null) return <p className="px-4 text-xs text-dim">This is a binary file.</p>;
  return (
    <>
      {content.isTruncated && <p className="px-4 pb-2 text-xs text-dim">Showing the first 1 MB of this file.</p>}
      <SourceText text={content.text} path={path} />
    </>
  );
}

export function FileViewer({ path, content, error, editorName, actions }: FileViewerProps) {
  const openTitle = editorName ? `Open in ${editorName}` : "Pick an editor in Settings first";
  const clipboard = useCopyToClipboard();
  return (
    <section aria-label={`File ${path}`} className="flex min-h-0 flex-[1_1_60%] flex-col border-t border-line">
      <header className="flex h-10 shrink-0 items-center gap-1 ps-4 pe-2.5 text-text">
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={path}>
          {path}
        </span>
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label="Mention in chat"
          title="Mention in chat"
          onClick={() => actions.onMention(path)}
        >
          <AtSign />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={clipboard.isCopied ? "Copied" : "Copy path"}
          title="Copy path"
          onClick={() => clipboard.copy(path)}
        >
          {clipboard.isCopied ? <Check /> : <Copy />}
        </button>
        <span title={openTitle} className="inline-flex">
          <button
            type="button"
            className={ICON_BUTTON}
            aria-label={openTitle}
            disabled={!actions.onOpenInEditor}
            onClick={actions.onOpenInEditor ?? undefined}
          >
            <SquareArrowOutUpRight />
          </button>
        </span>
        <button type="button" className={ICON_BUTTON} aria-label="Close file" title="Close file" onClick={actions.onClose}>
          <X />
        </button>
      </header>
      <ViewerBody content={content} error={error} path={path} />
    </section>
  );
}
