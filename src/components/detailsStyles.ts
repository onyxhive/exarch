import { cn, FOCUS_RING } from "./ui";

const ROW_HOVER = "hover:bg-press";

const CONTROL = cn(
  "relative h-8 min-w-0 cursor-pointer rounded-[13px] text-left",
  "text-[13.5px] whitespace-nowrap text-text outline-none transition-colors duration-120",
  "disabled:pointer-events-none disabled:opacity-64 [&_svg]:shrink-0",
  FOCUS_RING,
);

export const DETAILS_ROW = cn(CONTROL, "flex w-full items-center justify-start gap-2.5 px-2.5", ROW_HOVER);

export const DETAILS_SELECT_ROW = cn(
  CONTROL,
  "flex w-full items-center justify-start",
  ROW_HOVER,
  "aria-expanded:bg-press",
);

export const DETAILS_STATIC_ROW = cn(
  "flex h-8 w-full min-w-0 items-center gap-2.5 rounded-[13px] px-2.5 text-[13.5px] text-text",
);

export const DETAILS_ICON = "size-4 shrink-0 text-soft";

export const DETAILS_LABEL = "min-w-0 truncate";

export const DETAILS_SPLIT_GROUP = cn(
  "group/details-split relative flex w-full items-center rounded-[13px]",
  ROW_HOVER,
  "has-[[aria-expanded=true]]:bg-press",
);

export const DETAILS_SPLIT_PRIMARY = cn(
  CONTROL,
  "flex flex-1 items-center justify-start gap-2.5 rounded-e-none px-2.5",
  ROW_HOVER,
);

export const DETAILS_SPLIT_SECONDARY = cn(
  CONTROL,
  "inline-flex w-8 shrink-0 items-center justify-center rounded-s-none px-0",
  ROW_HOVER,
);

export const DETAILS_SPLIT_SEPARATOR = cn(
  "h-4 w-px shrink-0 bg-transparent group-hover/details-split:bg-line",
  "group-has-[[aria-expanded=true]]/details-split:bg-line",
);

export const DETAILS_ICON_ACTION = cn(
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-soft",
  "transition-colors hover:text-bright disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4",
  ROW_HOVER,
  FOCUS_RING,
);

export const DETAILS_SECTION = "p-1.5 [&+&]:border-t [&+&]:border-line-2";

export const DETAILS_ANCHORED_POPUP = "surface-pop absolute top-full right-0 left-0 z-20 mt-1";
