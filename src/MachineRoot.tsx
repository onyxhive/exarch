import App from "./App";
import { PRIMARY_BUTTON } from "./components/ui";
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

export function MachineRoot() {
  const { activeId, saved, isLoaded, sessions } = useMachines();
  if (activeId === THIS_MAC) return <App key={THIS_MAC} />;
  if (!isLoaded) return <div className="h-full bg-main" />;
  if (sessions === 0) return <MachineWaiting machine={saved.find((machine) => machine.id === activeId) ?? null} />;
  return <App key={`${activeId}:${sessions}`} />;
}
