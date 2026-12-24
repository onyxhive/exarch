import { cn } from "./ui";

export const NAV_ITEM = "data-workspace-nav";

export const WORKSPACE_ROW = cn(
  "flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-row ps-[7px] pe-2.5 text-left",
  "font-medium text-text outline-none hover:bg-pop-on focus-visible:bg-pop-on",
  "focus-visible:shadow-[inset_0_0_0_2px_var(--call)] aria-[current=true]:bg-pop-on aria-[current=true]:text-bright",
  "[&>svg]:size-4.5 [&>svg]:shrink-0 [&>svg]:text-soft",
);
