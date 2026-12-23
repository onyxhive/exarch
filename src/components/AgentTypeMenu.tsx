import { Bot, ChevronsUpDown } from "lucide-react";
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

export const FOOTER_MENU_ROW = cn(MENU_ITEM, "py-[5px]");

interface AgentRowProps {
  profile: AgentProfile;
  isSelected: boolean;
  lockReason?: string;
  onPick: () => void;
}

function AgentRow({ profile, isSelected, lockReason, onPick }: AgentRowProps) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={isSelected}
      title={lockReason}
      disabled={lockReason !== undefined}
      className={FOOTER_MENU_ROW}
      onClick={onPick}
    >
      <span className="grid min-w-0 flex-1">
        <span className="truncate">{agentLabelOf(profile.name)}</span>
        {profile.description && (
          <span className="line-clamp-2 text-[12.5px] leading-4 font-normal text-soft">{profile.description}</span>
        )}
      </span>
      <OptionCheck isSelected={isSelected} />
    </button>
  );
}

export function AgentTypeMenu({ agents, agent, onChange, lockReasonFor }: AgentTypeMenuProps) {
  const popup = usePopup();
  const label = agentLabelOf(agent);

  function pick(name: string) {
    onChange(name);
    popup.close();
  }

  return (
    <div className="relative" ref={popup.rootRef}>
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
        <div role="menu" aria-label="Agent type" className={FOOTER_MENU_POPUP}>
          <MenuLabel>Agent type</MenuLabel>
          <div className="flex min-h-0 flex-col gap-px overflow-y-auto">
            {[MAIN_AGENT_PROFILE, ...agents].map((profile) => (
              <AgentRow
                key={profile.name}
                profile={profile}
                isSelected={profile.name === agent}
                lockReason={lockReasonFor?.({ agent: profile.name })}
                onPick={() => pick(profile.name)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
