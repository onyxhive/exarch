import type { ComponentProps, ReactNode } from "react";

type ClassPart = string | false | null | undefined;

export function cn(...parts: ClassPart[]): string {
  return parts.filter(Boolean).join(" ");
}

export const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export const SIDE_PANEL = cn(
  "flex h-full w-(--diff-panel-width) shrink-0 flex-col overflow-hidden border-l border-line",
  "bg-main",
);

export const SIDE_PANEL_TOOLBAR = "flex h-10 shrink-0 items-center gap-2 border-b border-line px-3 text-sm";

export const ICON_BUTTON = cn(
  "relative inline-flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full",
  "text-soft transition-[background-color,color,transform] duration-150 ease-fluid hover:bg-press hover:text-bright",
  "active:scale-96 disabled:pointer-events-none disabled:opacity-45",
  "aria-pressed:bg-raised aria-pressed:text-bright aria-pressed:shadow-lift-btn",
  "aria-expanded:bg-raised aria-expanded:text-bright aria-expanded:shadow-lift-btn",
  "[&_svg]:size-4 [&_svg]:shrink-0",
  FOCUS_RING,
);

export const CAPSULE_BUTTON = cn(
  "relative inline-flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-soft",
  "transition-[background-color,color,opacity] duration-150 hover:text-bright active:opacity-70",
  "aria-pressed:bg-thumb aria-pressed:text-bright aria-expanded:bg-thumb aria-expanded:text-bright",
  "disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  FOCUS_RING,
);

export const INLINE_BUTTON = cn(
  "inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium underline-offset-2 hover:underline",
  "focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60",
);

const PILL = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-[13.5px]",
  "font-semibold whitespace-nowrap transition-[background-color,color,transform,opacity] duration-150 ease-fluid",
  "active:scale-96 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  FOCUS_RING,
);

export const OUTLINE_BUTTON = cn(PILL, "bg-control text-bright hover:bg-control-on [&_svg]:text-soft");

export const TEXT_INPUT = cn(
  "h-8 w-full min-w-0 rounded-[10px] bg-well px-[11px] text-sm text-bright shadow-[inset_0_0_0_1px_var(--line)]",
  "outline-none transition-shadow placeholder:text-dim focus-visible:shadow-[inset_0_0_0_1.5px_var(--call)]",
  "aria-invalid:shadow-[inset_0_0_0_1.5px_var(--bad)]",
);

export const PRIMARY_BUTTON = cn(PILL, "bg-bright text-ink shadow-[0_1px_2px_rgb(0_0_0/20%)] hover:bg-bright-on");

export const GHOST_BUTTON = cn(PILL, "font-medium text-soft hover:bg-press hover:text-bright");

export const DANGER_BUTTON = cn(PILL, "bg-control text-bad hover:bg-control-on");

export const MENU_POPUP = "surface-pop z-50 p-[5px] text-[13px] text-text";

export const MENU_ITEM = cn(
  "flex min-h-6.5 w-full cursor-pointer select-none items-center gap-[9px] rounded-menu-item px-[9px] py-[3px]",
  "text-left text-[13px] leading-[18px] font-medium text-text outline-none hover:bg-pop-on hover:text-bright",
  "focus-visible:bg-pop-on focus-visible:text-bright disabled:cursor-not-allowed disabled:text-soft",
  "disabled:hover:bg-transparent aria-checked:text-bright [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-soft",
);

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-1 rounded",
        "px-0.5 font-sans text-[11.5px] font-medium tracking-[0.02em] text-dim",
        className,
      )}
      {...props}
    />
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-[9px] pt-[5px] pb-[3px] text-[12.5px] text-soft">{children}</div>;
}

export function MenuSeparator() {
  return <div role="separator" className="mx-[9px] my-[5px] h-px bg-line" />;
}
