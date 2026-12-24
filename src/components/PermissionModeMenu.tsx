import { useId } from "react";
import { ChevronsUpDown, Shield, ShieldOff } from "lucide-react";
import type { OptionLock } from "../liveOptions";
import { isFullAccess, PERMISSION_MODE_INFO, PERMISSION_MODES, type PermissionMode } from "../permissionModes";
import { FOOTER_MENU_BUTTON, FOOTER_MENU_LIST, FOOTER_MENU_POPUP, FOOTER_MENU_ROW, LockNote } from "./AgentTypeMenu";
import { OptionCheck } from "./ComposerControls";
import { MenuLabel } from "./ui";
import { usePopup } from "./usePopup";

interface PermissionModeMenuProps {
  mode: PermissionMode;
  onPick: (mode: PermissionMode) => void;
  lockReasonFor?: OptionLock;
}

export function PermissionModeMenu({ mode, onPick, lockReasonFor }: PermissionModeMenuProps) {
  const popup = usePopup();
  const lockNoteId = useId();
  const rows = PERMISSION_MODES.map((candidate) => ({
    candidate,
    lockReason: lockReasonFor?.({ permissionMode: candidate }),
  }));
  const lockReason = rows.find((row) => row.lockReason !== undefined)?.lockReason;
  const ModeIcon = isFullAccess(mode) ? ShieldOff : Shield;

  function pick(candidate: PermissionMode) {
    onPick(candidate);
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
        <ModeIcon className="size-4" strokeWidth={1.7} />
        <span className="sr-only">Permissions:</span>
        <span className="truncate">{PERMISSION_MODE_INFO[mode].shortLabel}</span>
        <ChevronsUpDown className="size-3.25" strokeWidth={2} />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Permissions"
          aria-describedby={lockReason ? lockNoteId : undefined}
          className={FOOTER_MENU_POPUP}
        >
          <MenuLabel>Permissions</MenuLabel>
          {lockReason && <LockNote id={lockNoteId} reason={lockReason} />}
          <div className={FOOTER_MENU_LIST}>
            {rows.map(({ candidate, lockReason: rowLockReason }) => {
              const info = PERMISSION_MODE_INFO[candidate];
              return (
                <button
                  key={candidate}
                  type="button"
                  role="menuitemradio"
                  aria-checked={candidate === mode}
                  disabled={rowLockReason !== undefined}
                  className={FOOTER_MENU_ROW}
                  onClick={() => pick(candidate)}
                >
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate">{info.shortLabel}</span>
                    <span className="text-[12.5px] leading-4 font-normal text-soft">{info.description}</span>
                  </span>
                  <OptionCheck isSelected={candidate === mode} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
