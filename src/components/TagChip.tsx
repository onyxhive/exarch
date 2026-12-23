import type { Tag } from "../types";
import { TONE_DOT } from "./TonePicker";
import { cn } from "./ui";

export function TagChip({ tag }: { tag: Tag }) {
  return (
    <span
      title={tag.name}
      className="inline-flex h-4.5 max-w-28 shrink-0 items-center gap-1 rounded-full bg-chip ps-1.5 pe-2 text-[11px] font-medium text-text"
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full opacity-80", TONE_DOT[tag.color])} />
      <span className="truncate">{tag.name}</span>
    </span>
  );
}
