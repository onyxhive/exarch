import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
  type ComponentProps,
  type ReactElement,
} from "react";
import { Code, TriangleAlert, Workflow } from "lucide-react";
import type { ExtraProps } from "react-markdown";
import { CopyButton } from "./CopyButton";
import { cn, FOCUS_RING } from "./ui";
import { useMermaidDiagram } from "./useMermaidDiagram";

const LANGUAGE_CLASS_PREFIX = "language-";
const PLAIN_LANGUAGE = "text";
const MERMAID_LANGUAGE = "mermaid";
const FENCE_OPENING = /^ {0,3}(`{3,}|~{3,})/;
const CONTAINER_PREFIX = /^[\s>]*/;
const LANGUAGE_NAMES: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  shell: "Shell",
  py: "Python",
  python: "Python",
  rs: "Rust",
  rust: "Rust",
  json: "JSON",
  yaml: "YAML",
  yml: "YAML",
  sql: "SQL",
  css: "CSS",
  html: "HTML",
  md: "Markdown",
  markdown: "Markdown",
  go: "Go",
  swift: "Swift",
  kotlin: "Kotlin",
  toml: "TOML",
  diff: "Diff",
  text: "Text",
  mermaid: "Mermaid",
};

const VIEW_TOGGLE_BUTTON = cn(
  "inline-flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full",
  "text-soft transition-colors hover:bg-press hover:text-bright [&_svg]:size-4",
  FOCUS_RING,
);

function languageNameOf(language: string): string {
  return LANGUAGE_NAMES[language.toLowerCase()] ?? language;
}

export const StreamingMarkdownContext = createContext<string | null>(null);

interface CodeElementProps {
  className?: string;
  children?: unknown;
}

function codeElementOf(children: ComponentProps<"pre">["children"]): ReactElement<CodeElementProps> | null {
  const only = Children.toArray(children)[0];
  return isValidElement<CodeElementProps>(only) ? only : null;
}

function languageOf(className: string | undefined): string {
  const languageClass = className?.split(" ").find((name) => name.startsWith(LANGUAGE_CLASS_PREFIX));
  return languageClass?.slice(LANGUAGE_CLASS_PREFIX.length) ?? PLAIN_LANGUAGE;
}

function textOf(children: unknown): string {
  return Children.toArray(children as ComponentProps<"pre">["children"])
    .map((child) => (typeof child === "string" ? child : ""))
    .join("")
    .replace(/\n$/, "");
}

function rawBlockOf(source: string, node: ExtraProps["node"]): string {
  return source.slice(node?.position?.start.offset ?? 0, node?.position?.end.offset);
}

function isClosedFence(rawBlock: string): boolean {
  const lines = rawBlock.trimEnd().split("\n");
  const opening = FENCE_OPENING.exec(lines[0])?.[1];
  if (!opening) return true;
  if (lines.length < 2) return false;
  const closing = lines[lines.length - 1].replace(CONTAINER_PREFIX, "").trimEnd();
  return closing.length >= opening.length && [...closing].every((character) => character === opening[0]);
}

function DiagramFailure({ message }: { message: string }) {
  return (
    <div
      role="note"
      title={message}
      className="flex min-w-0 items-center gap-1.5 px-3 pb-2 text-2xs text-warning-foreground select-none"
    >
      <TriangleAlert aria-hidden className="size-3 shrink-0" />
      <span className="truncate">Diagram failed to render: {message}</span>
    </div>
  );
}

interface ViewToggleProps {
  isShowingSource: boolean;
  onToggle: () => void;
}

function ViewToggle({ isShowingSource, onToggle }: ViewToggleProps) {
  const label = isShowingSource ? "Show diagram" : "Show source";
  const Icon = isShowingSource ? Workflow : Code;
  return (
    <button type="button" aria-label={label} title={label} onClick={onToggle} className={VIEW_TOGGLE_BUTTON}>
      <Icon />
    </button>
  );
}

export function MarkdownCodeBlock({ children, node }: ComponentProps<"pre"> & ExtraProps) {
  const code = codeElementOf(children);
  const language = languageOf(code?.props.className);
  const text = textOf(code?.props.children);
  const streamingSource = useContext(StreamingMarkdownContext);
  const isOpenFence = streamingSource !== null && !isClosedFence(rawBlockOf(streamingSource, node));
  const isMermaid = language.toLowerCase() === MERMAID_LANGUAGE;
  const diagram = useMermaidDiagram(isMermaid && !isOpenFence ? text : null);
  const diagramSvg = diagram.svg;
  const [isShowingSource, setIsShowingSource] = useState(false);
  const isShowingDiagram = diagramSvg !== null && !isShowingSource;
  return (
    <div
      dir="ltr"
      data-language={language}
      className="chat-markdown-codeblock my-[0.65rem] text-start"
    >
      <div className="chat-markdown-codeblock-header flex h-8.5 items-center justify-between gap-2 pr-1.5 pl-3.5 select-none">
        <span className="min-w-0 truncate text-[12.5px]">{languageNameOf(language)}</span>
        <span role="toolbar" aria-label="Code block actions" className="flex items-center gap-0.5">
          {diagramSvg !== null && (
            <ViewToggle isShowingSource={isShowingSource} onToggle={() => setIsShowingSource(!isShowingSource)} />
          )}
          <CopyButton text={text} label="Copy code" variant="code" />
        </span>
      </div>
      {isShowingDiagram ? (
        <div className="chat-markdown-diagram" dangerouslySetInnerHTML={{ __html: diagramSvg }} />
      ) : (
        <pre>{children}</pre>
      )}
      {diagram.error !== null && <DiagramFailure message={diagram.error} />}
    </div>
  );
}
