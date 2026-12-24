import App from "./App";
import { cn, PRIMARY_BUTTON } from "./components/ui";
import { THIS_MAC, useMachines, type MachineStatus, type SavedMachine } from "./machines";
import { switchMachine } from "./machineSwitch";

const WAITING_LINES: Record<MachineStatus, string> = {
  connecting: "Connecting to",
  online: "Connected to",
  offline: "Can't reach",
  restarting: "Waiting for a restart on",
  unauthorized: "The saved token was refused by",
  notAllowed: "Add a token to reach",
};

function MachineWaiting({ machine }: { machine: SavedMachine | null }) {
  const line = machine ? `${WAITING_LINES[machine.status]} ${machine.name}` : "That machine is no longer saved";
  return (
    <div data-tauri-drag-region className="flex h-full flex-col items-center justify-center gap-3 bg-main text-text">
      <p role="status" className="text-sm text-soft">
        {line}
      </p>
      <button type="button" className={PRIMARY_BUTTON} onClick={() => switchMachine(THIS_MAC)}>
        Back to This Mac
      </button>
    </div>
  );
}

const RECONNECTING_LINES: Record<MachineStatus, string> = {
  connecting: "Reconnecting to",
  online: "Connected to",
  offline: "Reconnecting to",
  restarting: "Waiting for a restart on",
  unauthorized: "The saved token was refused by",
  notAllowed: "Add a token to reach",
};

function ReconnectingNotice({ machine }: { machine: SavedMachine }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed top-2 left-1/2 z-50 flex h-8 -translate-x-1/2 items-center gap-2 rounded-full",
        "bg-float px-3.5 text-[13px] font-medium text-bright shadow-lift-2",
      )}
    >
      <span aria-hidden className="spinner-ring" />
      {`${RECONNECTING_LINES[machine.status]} ${machine.name}`}
    </div>
  );
}

export function MachineRoot() {
  const { activeId, saved, isLoaded, sessions } = useMachines();
  if (activeId === THIS_MAC) return <App key={THIS_MAC} />;
  if (!isLoaded) return <div className="h-full bg-main" />;
  const machine = saved.find((candidate) => candidate.id === activeId) ?? null;
  if (sessions === 0) return <MachineWaiting machine={machine} />;
  return (
    <>
      <App key={activeId} />
      {machine && machine.status !== "online" && <ReconnectingNotice machine={machine} />}
    </>
  );
}
