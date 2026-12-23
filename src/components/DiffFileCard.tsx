import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { DiffHunk, DiffLine, DiffLineKind, ParsedFileDiff } from "../diffText";
import { DiffStat } from "./DiffStat";
import { cn, FOCUS_RING } from "./ui";

const HUNK_SECTION = /^@@[^@]*@@\s*(.*)$/;

const ROW_TONE: Record<DiffLineKind, string> = {
  context: "",
  addition: "bg-diff-addition-surface/12",
  deletion: "bg-diff-deletion-surface/12",
};

const NUMBER_TONE: Record<DiffLineKind, string> = {
  context: "text-dim",
  addition: "text-soft",
  deletion: "text-soft",
};

const SIGN_TONE: Record<DiffLineKind, string> = {
  context: "",
  addition: "text-diff-addition",
  deletion: "text-diff-deletion",
};

const SIGN: Record<DiffLineKind, string> = {
  context: "",
  addition: "+",
  deletion: "−",
};

export const DIFF_CARD = "mb-2 overflow-clip rounded-[14px] bg-well not-dark:shadow-[inset_0_0_0_1px_var(--line-2)]";

function hunkLabel(header: string): string {
  const section = HUNK_SECTION.exec(header)?.[1]?.trim();
  return section || header;
}

function DiffRow({ line }: { line: DiffLine }) {
  return (
    <div className={cn("grid min-w-max grid-cols-[38px_16px_auto] pe-3.5", ROW_TONE[line.kind])}>
      <span aria-hidden className={cn("pe-2.25 text-right select-none", NUMBER_TONE[line.kind])}>
        {line.kind === "deletion" ? line.oldNumber : line.newNumber}
      </span>
      <span aria-hidden className={cn("select-none", SIGN_TONE[line.kind])}>
        {SIGN[line.kind]}
      </span>
      <pre className="font-[inherit] whitespace-pre">{line.text || " "}</pre>
    </div>
  );
}

function HunkRows({ hunk }: { hunk: DiffHunk }) {
  return (
    <>
      <div className="truncate py-1.25 ps-9.5 pe-3.5 text-dim">{hunkLabel(hunk.header)}</div>
      {hunk.lines.map((line, index) => (
        <DiffRow key={index} line={line} />
      ))}
    </>
  );
}

function DiffBody({ path, diff, isLoading }: { path: string; diff: ParsedFileDiff | null; isLoading: boolean }) {
  if (!diff) {
    return <p className="px-3.5 pb-3 text-xs text-dim">{isLoading ? "Loading the diff…" : "No text diff for this file"}</p>;
  }
  if (diff.isBinary) return <p className="px-3.5 pb-3 text-xs text-dim">Binary file, no text diff to show</p>;
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={`Changes in ${path}`}
      className={cn("overflow-x-auto pb-2.5 font-mono text-xs leading-5 text-(--code)", FOCUS_RING)}
    >
      {diff.hunks.map((hunk, index) => (
        <HunkRows key={index} hunk={hunk} />
      ))}
    </div>
  );
}

interface DiffFileCardProps {
  path: string;
  added: number;
  removed: number;
  diff: ParsedFileDiff | null;
  isLoading: boolean;
}

export function DiffFileCard({ path, added, removed, diff, isLoading }: DiffFileCardProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  return (
    <section className={DIFF_CARD}>
      <button
        type="button"
        title={path}
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((current) => !current)}
        className={cn(
          "flex h-9.5 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[14px] ps-2.5 pe-3.5 text-left text-text",
          "hover:text-bright",
          FOCUS_RING,
        )}
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3.75 shrink-0 text-dim transition-transform duration-200 ease-fluid",
            isExpanded && "rotate-90",
          )}
        />
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{path}</span>
        <DiffStat added={added} removed={removed} className="shrink-0 text-xs" />
      </button>
      {isExpanded && <DiffBody path={path} diff={diff} isLoading={isLoading} />}
    </section>
  );
}
