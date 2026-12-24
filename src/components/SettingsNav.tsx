import { Bell, Bot, ChevronLeft, Clock, Contrast, GitBranch, Info, Keyboard, Smartphone, type LucideIcon } from "lucide-react";
import { cn, FOCUS_RING } from "./ui";

export type SettingsPane =
  | "appearance"
  | "notifications"
  | "providers"
  | "schedules"
  | "devices"
  | "git"
  | "shortcuts"
  | "about";

interface PaneInfo {
  id: SettingsPane;
  title: string;
  icon: LucideIcon;
}

const PANES: PaneInfo[] = [
  { id: "appearance", title: "Appearance", icon: Contrast },
  { id: "notifications", title: "Notifications", icon: Bell },
  { id: "providers", title: "Providers", icon: Bot },
  { id: "schedules", title: "Schedules", icon: Clock },
  { id: "devices", title: "Connected devices", icon: Smartphone },
  { id: "git", title: "Source control", icon: GitBranch },
  { id: "shortcuts", title: "Shortcuts", icon: Keyboard },
  { id: "about", title: "About", icon: Info },
];

const NAV_ITEM = cn(
  "flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 text-left text-[13.5px] font-medium",
  "text-text transition-[background-color,color] duration-150 hover:bg-hover [&_svg]:size-4 [&_svg]:text-soft",
  "aria-[current=page]:bg-sel aria-[current=page]:text-bright aria-[current=page]:shadow-lift-sel",
  FOCUS_RING,
);

export function settingsPaneTitle(pane: SettingsPane): string {
  return PANES.find((candidate) => candidate.id === pane)?.title ?? "";
}

export function SettingsBackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      title="Back (Esc)"
      onClick={onBack}
      className={cn(
        "flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-full ps-1 pe-2.5 text-[15.5px] font-semibold",
        "tracking-[-0.015em] text-bright transition-colors duration-150 hover:bg-press [&_svg]:size-4.5",
        "[&_svg]:text-soft",
        FOCUS_RING,
      )}
    >
      <ChevronLeft aria-hidden />
      <span className="sr-only">Back to chats from </span>
      Settings
    </button>
  );
}

export function SettingsNav({ current, onSelect }: { current: SettingsPane; onSelect: (pane: SettingsPane) => void }) {
  return (
    <nav aria-label="Settings sections" className="min-h-0 flex-1 overflow-y-auto px-1.5 pt-1 pb-4">
      <ul className="flex flex-col gap-px">
        {PANES.map(({ id, title, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={id === current ? "page" : undefined}
              onClick={() => onSelect(id)}
              className={NAV_ITEM}
            >
              <Icon aria-hidden />
              {title}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
