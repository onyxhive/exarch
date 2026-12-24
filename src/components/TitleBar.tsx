import type { ReactNode } from "react";
import { PanelLeft, PanelLeftClose, SquarePen } from "lucide-react";
import { cn, ICON_BUTTON } from "./ui";

export type View = "chat" | "prs" | "settings";

interface SidebarToggleProps {
  isSidebarOpen: boolean;
  isLocked: boolean;
  onToggleSidebar: () => void;
}

export function SidebarToggle({ isSidebarOpen, isLocked, onToggleSidebar }: SidebarToggleProps) {
  return (
    <div
      className={cn(
        "pointer-events-none fixed top-0 left-(--workspace-controls-left) z-50 ml-px flex h-(--topbar-height)",
        "items-center transition-[left] duration-200 ease-out motion-reduce:transition-none",
      )}
    >
      <button
        type="button"
        className={cn(ICON_BUTTON, "pointer-events-auto")}
        aria-label={isSidebarOpen ? "Hide sidebar" : "Show sidebar"}
        title={`${isSidebarOpen ? "Hide" : "Show"} sidebar (⌘B)`}
        disabled={isLocked}
        onClick={onToggleSidebar}
      >
        {isSidebarOpen ? <PanelLeftClose /> : <PanelLeft />}
      </button>
    </div>
  );
}

interface TopBarProps {
  isSidebarOpen: boolean;
  onNewChat?: () => void;
  children?: ReactNode;
}

export function TopBar({ isSidebarOpen, onNewChat, children }: TopBarProps) {
  return (
    <header
      data-tauri-drag-region
      className={cn(
        "bar-fade z-10 flex h-(--topbar-height) shrink-0 items-center gap-1 pr-4",
        "motion-spring transition-[padding-left] motion-reduce:transition-none",
        isSidebarOpen ? "pl-5" : "pl-(--workspace-titlebar-content-left)",
      )}
    >
      {!isSidebarOpen && onNewChat && (
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label="New chat"
          title="New chat (⌘N)"
          onClick={onNewChat}
        >
          <SquarePen />
        </button>
      )}
      {children}
    </header>
  );
}

export function TopBarHeading({ title, meta }: { title: string; meta: string }) {
  return (
    <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2 text-sm">
      <h1 className="truncate font-semibold tracking-[-0.005em] text-bright">{title}</h1>
      {meta && <span className="shrink-0 text-soft">{meta}</span>}
    </div>
  );
}
