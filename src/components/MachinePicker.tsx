import { useEffect, useState, type FormEvent } from "react";
import { Monitor, Plus, Server, Trash2 } from "lucide-react";
import {
  activeMachineId,
  addMachine,
  machineApi,
  removeMachine,
  THIS_MAC,
  useMachines,
  type DiscoveredMachine,
  type MachineDraft,
  type MachineStatus,
} from "../machines";
import { switchMachine } from "../machineSwitch";
import { cn, ICON_BUTTON, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";
import { NAV_ITEM, WORKSPACE_ROW } from "./workspaceMenu";

const STATUS_LABELS: Record<MachineStatus, string> = {
  connecting: "Connecting",
  online: "Online",
  offline: "Offline",
  restarting: "Restarting",
  unauthorized: "Token refused",
  notAllowed: "Needs a token",
};

const NAV_PROPS = { [NAV_ITEM]: "" };
const EMPTY_DRAFT: MachineDraft = { name: "", address: "", token: "" };

function StatusLine({ status }: { status: MachineStatus }) {
  return (
    <small className="flex items-center gap-1.5 text-[12.5px] leading-[17px] text-soft">
      <i aria-hidden className={cn("size-1.5 shrink-0 rounded-full", status === "online" ? "bg-good" : "bg-ghost")} />
      {STATUS_LABELS[status]}
    </small>
  );
}

export function ActiveMachineHeader() {
  const { activeId, saved } = useMachines();
  const machine = saved.find((candidate) => candidate.id === activeId);
  const Icon = machine ? Server : Monitor;
  return (
    <div className="flex min-h-11 items-center gap-2.5 py-1.5 ps-[9px] pe-1">
      <Icon aria-hidden className="size-[19px] shrink-0 text-soft" strokeWidth={1.7} />
      <span className="grid min-w-0 flex-1">
        <b className="truncate font-semibold text-bright">{machine?.name ?? "This Mac"}</b>
        <StatusLine status={machine?.status ?? "online"} />
      </span>
    </div>
  );
}

function useDiscovered(): DiscoveredMachine[] {
  const [discovered, setDiscovered] = useState<DiscoveredMachine[]>([]);
  useEffect(() => {
    let isCurrent = true;
    machineApi.discover().then(
      (found) => isCurrent && setDiscovered(found.filter((machine) => machine.probe !== "noHive")),
      () => isCurrent && setDiscovered([]),
    );
    return () => {
      isCurrent = false;
    };
  }, []);
  return discovered;
}

interface AddMachineFormProps {
  initial: MachineDraft;
  onAdded: (machineId: string) => void;
  onCancel: () => void;
}

function AddMachineForm({ initial, onAdded, onCancel }: AddMachineFormProps) {
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setIsAdding(true);
    try {
      const added = await addMachine({ ...draft, token: draft.token?.trim() || undefined });
      onAdded(added.id);
    } catch (error) {
      setProblem(String(error));
      setIsAdding(false);
    }
  }

  function field(key: keyof MachineDraft, label: string, placeholder: string) {
    return (
      <input
        aria-label={label}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        type={key === "token" ? "password" : "text"}
        value={draft[key] ?? ""}
        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
        className={TEXT_INPUT}
      />
    );
  }

  return (
    <form className="grid gap-1.5 px-2 py-1.5" onSubmit={submit} onKeyDown={(event) => event.stopPropagation()}>
      {field("name", "Machine name", "Name, like onyx")}
      {field("address", "Machine address", "Address, like onyx or 100.64.0.1")}
      {field("token", "Token", "Token, only if the machine asks for one")}
      {problem && <p className="text-[12.5px] text-bad">{problem}</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" className={cn(WORKSPACE_ROW, "w-auto")} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={isAdding}>
          Add machine
        </button>
      </div>
    </form>
  );
}

interface OtherMachinesProps {
  onSwitched: () => void;
}

export function OtherMachines({ onSwitched }: OtherMachinesProps) {
  const { activeId, saved } = useMachines();
  const discovered = useDiscovered();
  const [draft, setDraft] = useState<MachineDraft | null>(null);
  const others = saved.filter((machine) => machine.id !== activeId);

  function switchTo(machineId: string) {
    switchMachine(machineId);
    onSwitched();
  }

  async function adopt(machine: DiscoveredMachine) {
    const draftOf: MachineDraft = { name: machine.name, address: machine.dnsName };
    if (machine.probe === "needsToken") {
      setDraft(draftOf);
      return;
    }
    const added = await addMachine(draftOf).catch(() => null);
    if (added) switchTo(added.id);
  }

  return (
    <section aria-label="Other machines">
      {activeId !== THIS_MAC && (
        <button type="button" {...NAV_PROPS} className={WORKSPACE_ROW} onClick={() => switchTo(THIS_MAC)}>
          <Monitor strokeWidth={1.7} />
          <span className="truncate">This Mac</span>
        </button>
      )}
      {others.map((machine) => (
        <div key={machine.id} className="group/machine relative">
          <button type="button" {...NAV_PROPS} className={WORKSPACE_ROW} onClick={() => switchTo(machine.id)}>
            <Server strokeWidth={1.7} />
            <span className="truncate">{machine.name}</span>
            <span className="ms-auto shrink-0 text-[13px] font-normal text-soft group-hover/machine:invisible">
              {STATUS_LABELS[machine.status]}
            </span>
          </button>
          <span className="absolute inset-y-0 end-1 flex items-center">
            <button
              type="button"
              {...NAV_PROPS}
              className={cn(ICON_BUTTON, "size-7 opacity-0 group-hover/machine:opacity-100 focus-visible:opacity-100")}
              aria-label={`Remove ${machine.name}`}
              title="Remove machine"
              onClick={() => void removeMachine(machine.id)}
            >
              <Trash2 />
            </button>
          </span>
        </div>
      ))}
      {discovered.map((machine) => (
        <button
          key={machine.dnsName}
          type="button"
          {...NAV_PROPS}
          className={WORKSPACE_ROW}
          onClick={() => void adopt(machine)}
        >
          <Server strokeWidth={1.7} />
          <span className="truncate">{machine.name}</span>
          <span className="ms-auto shrink-0 text-[13px] font-normal text-soft">
            {machine.probe === "needsToken" ? "Needs a token" : "Found on your tailnet"}
          </span>
        </button>
      ))}
      {draft ? (
        <AddMachineForm
          initial={draft}
          onAdded={(machineId) => {
            setDraft(null);
            if (machineId !== activeMachineId()) switchTo(machineId);
          }}
          onCancel={() => setDraft(null)}
        />
      ) : (
        <button type="button" {...NAV_PROPS} className={WORKSPACE_ROW} onClick={() => setDraft(EMPTY_DRAFT)}>
          <Plus strokeWidth={1.8} />
          Add machine
        </button>
      )}
    </section>
  );
}
