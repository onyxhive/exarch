import { useState } from "react";
import { ChevronDown, ChevronRight, SquarePen } from "lucide-react";
import { firstLinesOf, type EditHunk, type EditLine, type FileEdits } from "../editDiff";
import { DiffStat } from "./DiffStat";
import { cn } from "./ui";
import { LINE_SURFACE, SIGN, SIGN_TONE } from "./UnifiedDiff";

const MAX_SHOWN_LINES = 400;
const HUNK_GAP = "⋯";

function EditLineRow({ line }: { line: EditLine }) {
  return (
    <div className={cn("flex min-w-full", LINE_SURFACE[line.kind])}>
      <span aria-hidden className={cn("w-5 shrink-0 select-none text-center", SIGN_TONE[line.kind])}>
        {SIGN[line.kind]}
      </span>
      <span className="pe-4 whitespace-pre text-foreground/90">{line.text || " "}</span>
    </div>
  );
}

function hiddenNotesOf(hiddenCount: number, isClipped: boolean): string[] {
  return [
    hiddenCount > 0 ? `${hiddenCount} more lines not shown` : null,
    isClipped ? "Very long change, cut short" : null,
  ].filter((note) => note !== null);
}

function EditHunks({ hunks, isClipped }: { hunks: readonly EditHunk[]; isClipped: boolean }) {
  const shown = firstLinesOf(hunks, MAX_SHOWN_LINES);
  return (
    <div className="mt-1 overflow-hidden rounded-md border border-border bg-code font-mono text-xs leading-5">
      <div className="overflow-x-auto py-1">
        <div className="inline-flex min-w-full flex-col">
          {shown.hunks.map((hunk, at) => (
            <div key={at} className="flex min-w-full flex-col">
              {at > 0 && <span className="px-2 text-muted-foreground/60 select-none">{HUNK_GAP}</span>}
              {hunk.map((line, index) => (
                <EditLineRow key={index} line={line} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {hiddenNotesOf(shown.hiddenCount, isClipped).map((note) => (
        <p key={note} className="px-2 pb-1 font-sans text-muted-foreground">
          {note}
        </p>
      ))}
    </div>
  );
}

function FileEditRow({ file }: { file: FileEdits }) {
  const [isOpen, setIsOpen] = useState(false);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={`Changes to ${file.name}`}
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 text-left text-xs",
          "text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-inset",
        )}
      >
        <SquarePen aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
        <span className="min-w-0 truncate">
          <span className="text-foreground/90">{file.name}</span>
          {file.folder && <span className="ms-2 text-muted-foreground/80">{file.folder}</span>}
        </span>
        <DiffStat added={file.added} removed={file.removed} className="shrink-0" />
        <Chevron aria-hidden className="size-3.5 shrink-0 opacity-70" />
      </button>
      {isOpen && <EditHunks hunks={file.hunks} isClipped={file.isClipped} />}
    </div>
  );
}

export function EditedFiles({ files }: { files: readonly FileEdits[] }) {
  if (files.length === 0) return null;
  return (
    <div className="mt-1 flex flex-col">
      {files.map((file) => (
        <FileEditRow key={file.path} file={file} />
      ))}
    </div>
  );
}
