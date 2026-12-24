import { useId } from "react";
import { Bot, ChevronsUpDown, Lock } from "lucide-react";
import type { AgentProfile } from "../agentEvents";
import { agentLabelOf, MAIN_AGENT, MAIN_AGENT_DESCRIPTION } from "../agentTypes";
import type { OptionLock } from "../liveOptions";
import { OptionCheck, POPUP_ENTER } from "./ComposerControls";
import { cn, FOCUS_RING, MENU_ITEM, MENU_POPUP, MenuLabel } from "./ui";
import { usePopup } from "./usePopup";

export interface AgentTypeChoice {
  agents: AgentProfile[];
  agent: string;
  onChange: (agent: string) => void;
}

interface AgentTypeMenuProps extends AgentTypeChoice {
  lockReasonFor?: OptionLock;
}

const MAIN_AGENT_PROFILE: AgentProfile = { name: MAIN_AGENT, description: MAIN_AGENT_DESCRIPTION };

export const FOOTER_MENU_BUTTON = cn(
  "inline-flex h-7.5 max-w-44 shrink-0 cursor-pointer items-center gap-[7px] rounded-full ps-[11px] pe-[9px]",
  "text-[13.5px] font-medium whitespace-nowrap text-text transition-colors duration-150",
  "hover:bg-press aria-expanded:bg-press disabled:pointer-events-none disabled:opacity-45",
  "[&>svg]:shrink-0 [&>svg]:text-soft",
  FOCUS_RING,
);

export const FOOTER_MENU_POPUP = cn(
  MENU_POPUP,
  POPUP_ENTER,
  "absolute right-0 bottom-full mb-2 flex max-h-80 w-72 origin-bottom-right flex-col",
);

export const FOOTER_MENU_LIST = "flex min-h-0 flex-col gap-px overflow-y-auto overscroll-contain";

export const FOOTER_MENU_ROW = cn(MENU_ITEM, "shrink-0 py-[5px]");

const AGENT_ROW = cn(FOOTER_MENU_ROW, "items-start");

interface AgentRowProps {
  profile: AgentProfile;
  isSelected: boolean;
  isLocked: boolean;
  onPick: () => void;
}

function AgentRow({ profile, isSelected, isLocked, onPick }: AgentRowProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={isSelected}
      disabled={isLocked}
      className={AGENT_ROW}
      onClick={onPick}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{agentLabelOf(profile.name)}</span>
        {profile.description && (
          <span className="line-clamp-2 text-[12.5px] leading-4 font-normal text-soft">{profile.description}</span>
        )}
      </span>
      <span className="flex h-4.5 shrink-0 items-center">
        <OptionCheck isSelected={isSelected} />
      </span>
    </button>
  );
}

export function LockNote({ id, reason }: { id: string; reason: string }) {
  return (
    <p id={id} className="mx-[5px] mb-1 flex gap-2 rounded-menu-item bg-pop-on px-2 py-1.5 text-[12.5px] leading-4 text-soft">
      <Lock aria-hidden="true" className="mt-px size-3.5 shrink-0" strokeWidth={1.8} />
      {reason}
    </p>
  );
}

export function AgentTypeMenu({ agents, agent, onChange, lockReasonFor }: AgentTypeMenuProps) {
  const popup = usePopup();
  const lockNoteId = useId();
  const label = agentLabelOf(agent);
  const rows = [MAIN_AGENT_PROFILE, ...agents].map((profile) => ({
    profile,
    lockReason: lockReasonFor?.({ agent: profile.name }),
  }));
  const lockReason = rows.find((row) => row.lockReason !== undefined)?.lockReason;

  function pick(name: string) {
    onChange(name);
    popup.close();
  }

  return (
    <div ref={popup.rootRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        className={FOOTER_MENU_BUTTON}
        onClick={popup.toggle}
      >
        <Bot className="size-4" strokeWidth={1.7} />
        <span className="sr-only">Agent type:</span>
        <span className="truncate">{label}</span>
        <ChevronsUpDown className="size-3.25" strokeWidth={2} />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Agent type"
          aria-describedby={lockReason ? lockNoteId : undefined}
          className={FOOTER_MENU_POPUP}
        >
          <MenuLabel>Agent type</MenuLabel>
          {lockReason && <LockNote id={lockNoteId} reason={lockReason} />}
          <div className={FOOTER_MENU_LIST}>
            {rows.map((row) => (
              <AgentRow
                key={row.profile.name}
                profile={row.profile}
                isSelected={row.profile.name === agent}
                isLocked={row.lockReason !== undefined}
                onPick={() => pick(row.profile.name)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
