import { cn, FOCUS_RING } from "./ui";

const ROW_HOVER = "hover:bg-press aria-expanded:bg-press";

const CONTROL = cn(
  "relative h-8 min-w-0 cursor-pointer rounded-[13px] text-left",
  "text-[13.5px] whitespace-nowrap text-text outline-none transition-colors duration-120",
  "disabled:pointer-events-none disabled:opacity-64 [&_svg]:shrink-0",
  FOCUS_RING,
);

export const DETAILS_ROW = cn(CONTROL, "flex w-full items-center justify-start gap-2.5 px-2.5", ROW_HOVER);

export const DETAILS_SELECT_ROW = cn(CONTROL, "flex w-full items-center justify-start", ROW_HOVER);

export const DETAILS_ICON = "size-4 shrink-0 text-soft";

export const DETAILS_CHEVRON = "ms-auto size-3.75 shrink-0 text-dim";

export const DETAILS_END = "ms-auto flex shrink-0 items-center gap-1.5 text-[12.5px] text-dim";

export const DETAILS_LABEL = "min-w-0 truncate";

export const DETAILS_SECTION = "p-1.5 [&+&]:border-t [&+&]:border-line-2";

export const DETAILS_ANCHORED_POPUP = "surface-pop absolute top-full right-0 left-0 z-20 mt-1";
