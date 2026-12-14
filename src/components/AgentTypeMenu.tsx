import { Bot, ChevronLeft } from "lucide-react";
import type { AgentProfile } from "../agentEvents";
import { agentLabelOf, MAIN_AGENT, MAIN_AGENT_DESCRIPTION } from "../agentTypes";
import type { OptionLock } from "../liveOptions";
import { OptionCheck } from "./ComposerControls";
import { cn, MENU_ITEM, MENU_POPUP, MenuLabel } from "./ui";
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
      title={lockReason ?? profile.description}
      disabled={lockReason !== undefined}
      className={cn(MENU_ITEM, "items-start")}
      onClick={onPick}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{agentLabelOf(profile.name)}</span>
        {profile.description && (
          <span className="line-clamp-2 text-xs text-muted-foreground">{profile.description}</span>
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
    <div ref={popup.rootRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        aria-label={`Agent type: ${label}`}
        className={cn(
          "inline-flex h-7 max-w-40 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground",
          "hover:bg-accent hover:text-foreground aria-expanded:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
          "focus-visible:outline-none",
        )}
        onClick={popup.toggle}
      >
        <Bot className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
        <ChevronLeft className="size-3 shrink-0" />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Agent type"
          className={cn(MENU_POPUP, "absolute right-full bottom-0 me-2 flex max-h-80 w-72 flex-col")}
        >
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
