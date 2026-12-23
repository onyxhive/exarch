import type { DiffFile } from "../types";
import { cn } from "./ui";

type LineCounts = Pick<DiffFile, "added" | "removed">;

export function totalOf(files: LineCounts[], key: keyof LineCounts): number {
  return files.reduce((sum, file) => sum + file[key], 0);
}

export function DiffStat({ added, removed, className }: { added: number; removed: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 tabular-nums", className)}>
      <span aria-hidden="true" className="text-diff-addition">
        +{added}
      </span>
      <span aria-hidden="true" className="text-diff-deletion">
        −{removed}
      </span>
      <span className="sr-only">
        {added} additions, {removed} deletions
      </span>
    </span>
  );
}
