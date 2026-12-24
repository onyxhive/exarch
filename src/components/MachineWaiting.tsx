import type { CSSProperties } from "react";
import { Monitor, Server } from "lucide-react";
import { THIS_MAC, type MachineStatus, type SavedMachine } from "../machines";
import { switchMachine } from "../machineSwitch";
import { MACHINE_ICON, MACHINE_ROW, MachineLabel, STATUS_LABELS } from "./MachinePicker";
import { SIDEBAR_SURFACE } from "./Sidebar";
import { cn, PRIMARY_BUTTON } from "./ui";

interface WaitingCopy {
  title: (name: string) => string;
  detail: string;
  isTrying: boolean;
}

const ADD_AGAIN = "Remove it from the workspace menu, then add it again with the token from its Exarch settings.";

const WAITING_COPY: Record<MachineStatus, WaitingCopy> = {
  connecting: {
    title: (name) => `Connecting to ${name}`,
    detail: "Reaching it over Tailscale. Its workspaces open as soon as it answers.",
    isTrying: true,
  },
  online: {
    title: (name) => `Connected to ${name}`,
    detail: "Opening its workspaces.",
    isTrying: false,
  },
  offline: {
    title: (name) => `Can’t reach ${name}`,
    detail: "Check that it is awake, on Tailscale, and running Exarch. Exarch keeps trying.",
    isTrying: true,
  },
  restarting: {
    title: (name) => `${name} is restarting`,
    detail: "Exarch is starting again there. This takes a few seconds.",
    isTrying: true,
  },
  unauthorized: {
    title: (name) => `${name} did not accept the token`,
    detail: ADD_AGAIN,
    isTrying: false,
  },
  notAllowed: {
    title: (name) => `${name} needs a token`,
    detail: ADD_AGAIN,
    isTrying: false,
  },
};

const MAC_WINDOW_CONTROLS_INSET = { "--workspace-controls-left": "80px" } as CSSProperties;
const WINDOW_INSET = navigator.platform.startsWith("Mac") ? MAC_WINDOW_CONTROLS_INSET : undefined;

const GONE_TITLE = "That machine is no longer saved";
const GONE_DETAIL = "It was removed from this Mac. Its chats are still on that machine.";

function WaitingSidebar({ machine }: { machine: SavedMachine | null }) {
  const copy = machine ? WAITING_COPY[machine.status] : null;
  return (
    <aside
      aria-label="Machine"
      className={cn(
        "absolute top-(--float-gap) bottom-(--float-gap) left-(--float-gap) flex w-(--sidebar-width) flex-col",
        SIDEBAR_SURFACE,
      )}
    >
      <div
        data-tauri-drag-region
        className={cn(
          "mb-1 flex h-[calc(var(--topbar-height)-2*var(--float-gap))] shrink-0 items-center pr-2",
          "pl-[calc(var(--workspace-titlebar-content-left)-var(--float-gap))]",
        )}
      >
        <span className="ms-0.5 truncate ps-2 text-[15.5px] font-bold tracking-[-0.022em] text-bright">
          {machine?.name ?? "Machine"}
        </span>
      </div>
      <div className="px-2 text-[13.5px]">
        <div className={cn(MACHINE_ROW, "pe-2.5")}>
          <Server aria-hidden className={MACHINE_ICON} strokeWidth={1.7} />
          <MachineLabel
            name={machine?.address ?? "Not saved"}
            line={machine ? STATUS_LABELS[machine.status] : "Removed"}
            isOnline={machine?.status === "online"}
            isBusy={copy?.isTrying ?? false}
          />
        </div>
      </div>
    </aside>
  );
}

export function MachineWaiting({ machine }: { machine: SavedMachine | null }) {
  const copy = machine ? WAITING_COPY[machine.status] : null;
  return (
    <div style={WINDOW_INSET} data-workspace-root className="relative h-full bg-main text-[13.5px] text-text">
      <WaitingSidebar machine={machine} />
      <main
        data-tauri-drag-region
        className="absolute inset-y-0 right-0 left-[calc(var(--sidebar-width)+var(--float-gap))] grid place-items-center px-6"
      >
        <div className="flex max-w-[340px] flex-col items-center text-center">
          <span
            aria-hidden
            className={cn(
              "mb-4 grid size-11 place-items-center rounded-[14px] bg-control text-soft",
              "shadow-[inset_0_0_0_1px_var(--line)]",
            )}
          >
            <Server className="size-5.5" strokeWidth={1.6} />
          </span>
          <div role="status" aria-live="polite" className="grid justify-items-center gap-1.5">
            <h1 className="text-[15.5px] font-bold tracking-[-0.022em] text-balance text-bright">
              {machine && copy ? copy.title(machine.name) : GONE_TITLE}
            </h1>
            <p className="leading-5 text-pretty text-soft">{copy ? copy.detail : GONE_DETAIL}</p>
          </div>
          <button type="button" className={cn(PRIMARY_BUTTON, "mt-6")} onClick={() => switchMachine(THIS_MAC)}>
            <Monitor aria-hidden strokeWidth={1.8} />
            Back to This Mac
          </button>
        </div>
      </main>
    </div>
  );
}
