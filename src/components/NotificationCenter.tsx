import { Bell } from "lucide-react";
import { elapsedSince } from "../tasks";
import type { Chat, NotificationEntry, Project } from "../types";
import { CAPSULE_BUTTON, cn, FOCUS_RING, GHOST_BUTTON } from "./ui";
import { ANCHORED_POPOVER, useAnchoredPosition } from "./useAnchoredPosition";
import { usePopup } from "./usePopup";

const POPOVER_WIDTH = "22.5rem";
const UNGROUPED_KEY = "exarch";
const UNGROUPED_TITLE = "Exarch";

export interface NotificationCenterActions {
  onOpen: (entry: NotificationEntry) => void;
  onMarkAllRead: () => void;
  onClear: () => void;
}

interface NotificationCenterProps {
  entries: NotificationEntry[];
  unreadCount: number;
  projects: Project[];
  chats: Chat[];
  actions: NotificationCenterActions;
}

interface ProjectLookup {
  projects: Project[];
  chats: Chat[];
}

interface GroupIdentity {
  key: string;
  title: string;
}

interface NotificationGroup extends GroupIdentity {
  entries: NotificationEntry[];
}

const HEADER_BUTTON = cn(GHOST_BUTTON, "h-7 px-3 text-[13px]");

function groupIdentityOf(entry: NotificationEntry, lookup: ProjectLookup): GroupIdentity {
  const projectId = entry.projectId ?? lookup.chats.find((chat) => chat.id === entry.taskId)?.projectId;
  const project = lookup.projects.find((candidate) => candidate.id === projectId);
  if (project) return { key: project.id, title: project.name };
  if (entry.taskId && entry.detail) return { key: `detail:${entry.detail}`, title: entry.detail };
  return { key: UNGROUPED_KEY, title: UNGROUPED_TITLE };
}

function groupsOf(entries: NotificationEntry[], lookup: ProjectLookup): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  const newestFirst = [...entries].sort((first, second) => second.createdAt - first.createdAt);
  for (const entry of newestFirst) {
    const identity = groupIdentityOf(entry, lookup);
    const group = groups.get(identity.key) ?? { ...identity, entries: [] };
    group.entries.push(entry);
    groups.set(identity.key, group);
  }
  return [...groups.values()];
}

function detailWithin(entry: NotificationEntry, group: NotificationGroup): string {
  return entry.detail === group.title ? "" : entry.detail;
}

interface NotificationRowProps {
  entry: NotificationEntry;
  detail: string;
  onOpen: (entry: NotificationEntry) => void;
}

function NotificationRow({ entry, detail, onOpen }: NotificationRowProps) {
  return (
    <li>
      <button
        type="button"
        title={detail || undefined}
        onClick={() => onOpen(entry)}
        className={cn(
          "grid w-full cursor-pointer grid-cols-[0.5rem_1fr_auto] items-center gap-x-2.25 rounded-row px-3 pt-1.75 pb-2",
          "text-left text-soft transition-colors duration-150 hover:bg-pop-on focus-visible:bg-pop-on",
          FOCUS_RING,
        )}
      >
        {entry.isRead ? (
          <span />
        ) : (
          <span className="size-1.5 rounded-full bg-call">
            <span className="sr-only">Unread</span>
          </span>
        )}
        <span
          className={cn(
            "min-w-0 [overflow-wrap:anywhere]",
            entry.isRead ? "font-medium text-text" : "font-semibold text-bright",
          )}
        >
          {entry.headline}
        </span>
        <span className="self-start text-[12.5px] leading-5 tabular-nums">{elapsedSince(entry.createdAt, Date.now())}</span>
        {detail && (
          <span className="col-start-2 col-end-4 line-clamp-2 text-[13px] leading-[18px] [overflow-wrap:anywhere]">
            {detail}
          </span>
        )}
      </button>
    </li>
  );
}

export function NotificationCenter({ entries, unreadCount, projects, chats, actions }: NotificationCenterProps) {
  const popup = usePopup();
  const position = useAnchoredPosition(popup.rootRef, popup.isOpen, POPOVER_WIDTH);
  const label = unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications";

  function open(entry: NotificationEntry) {
    actions.onOpen(entry);
    if (entry.taskId) popup.close();
  }

  return (
    <div ref={popup.rootRef} className="flex min-w-0 flex-1">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={popup.isOpen}
        onClick={popup.toggle}
        className={cn(CAPSULE_BUTTON, "w-full")}
      >
        <Bell />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-call shadow-[0_0_0_2px_var(--g-side)]"
          />
        )}
      </button>
      {popup.isOpen && position && (
        <div role="dialog" aria-label="Notifications" style={position} className={ANCHORED_POPOVER}>
          <header className="flex shrink-0 items-center gap-0.5 ps-4.5 pe-2 pt-2.5 pb-1.5">
            <h2 className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-bright">Notifications</h2>
            {entries.length > 0 && (
              <>
                <button type="button" className={HEADER_BUTTON} disabled={unreadCount === 0} onClick={actions.onMarkAllRead}>
                  Mark all read
                </button>
                <button type="button" className={HEADER_BUTTON} onClick={actions.onClear}>
                  Clear
                </button>
              </>
            )}
          </header>
          {entries.length === 0 ? (
            <div className="px-4 pt-6 pb-10 text-center text-dim">
              <p className="mb-0.75 font-semibold text-text">Nothing new</p>
              Chats that finish or need you show up here
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
              {groupsOf(entries, { projects, chats }).map((group) => (
                <section key={group.key} aria-label={group.title}>
                  <h3 className="px-4.5 pt-2 pb-0.75 text-[12.5px] text-soft">{group.title}</h3>
                  <ul className="mx-1.5 flex flex-col">
                    {group.entries.map((entry) => (
                      <NotificationRow
                        key={entry.id}
                        entry={entry}
                        detail={detailWithin(entry, group)}
                        onOpen={open}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
