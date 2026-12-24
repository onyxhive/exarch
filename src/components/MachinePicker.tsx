import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Ellipsis, Laptop, Monitor, Plus, Server, type LucideIcon } from "lucide-react";
import {
  addMachine,
  machineApi,
  removeMachine,
  THIS_MAC,
  useMachines,
  type DiscoveredMachine,
  type MachineDraft,
  type MachineStatus,
  type SavedMachine,
} from "../machines";
import { switchMachine } from "../machineSwitch";
import { cn, DANGER_GHOST_BUTTON, GHOST_BUTTON, ICON_BUTTON, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";
import { NAV_ITEM, WORKSPACE_ROW } from "./workspaceMenu";

export const STATUS_LABELS: Record<MachineStatus, string> = {
  connecting: "Connecting",
  online: "Online",
  offline: "Offline",
  restarting: "Restarting",
  unauthorized: "Token not accepted",
  notAllowed: "Needs a token",
};

const NAV_PROPS = { [NAV_ITEM]: "" };
const DIVIDER = "mx-2 my-1.5 h-px border-0 bg-line-2";
const ADDRESS_PATTERN = /^[\w.-]+$/;
export const MACHINE_ICON = "size-4.75 shrink-0 text-soft";
export const MACHINE_ROW = "flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-row py-1.5 ps-[9px] text-left";
const MACHINE_BUTTON = cn(
  MACHINE_ROW,
  "cursor-pointer outline-none hover:bg-pop-on focus-visible:bg-pop-on",
  "focus-visible:shadow-[inset_0_0_0_2px_var(--call)] disabled:cursor-progress",
);
const SMALL_TEXT = "text-[12.5px] leading-[17px] text-soft";
const FIELD_LABEL = "grid gap-1 text-[12.5px] font-medium text-soft";
const MONO_INPUT = cn(TEXT_INPUT, "font-mono text-[13px] placeholder:font-sans placeholder:text-sm");

interface MachineForm {
  title: string;
  detail: string;
  values: MachineDraft;
  problem: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stopAtEscape(onEscape: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") event.stopPropagation();
  };
}

function StatusDot({ isOnline }: { isOnline: boolean }) {
  return (
    <i
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", isOnline ? "bg-good" : "shadow-[inset_0_0_0_1.5px_var(--dim)]")}
    />
  );
}

interface MachineLabelProps {
  name: string;
  line: string;
  isOnline: boolean;
  isBusy?: boolean;
}

export function MachineLabel({ name, line, isOnline, isBusy = false }: MachineLabelProps) {
  return (
    <span className="grid min-w-0 flex-1">
      <b translate="no" className={cn("truncate font-semibold", isOnline ? "text-bright" : "text-soft")}>
        {name}
      </b>
      <small className={cn("flex min-w-0 items-center gap-1.5", SMALL_TEXT)}>
        {isBusy ? <span aria-hidden className="spinner-ring" /> : <StatusDot isOnline={isOnline} />}
        <span className="truncate">{line}</span>
      </small>
    </span>
  );
}

interface MachineHeadProps {
  icon: LucideIcon;
  name: string;
  status: MachineStatus;
  onSwitch: (() => void) | null;
  trailing?: ReactNode;
}

function MachineHead({ icon: Icon, name, status, onSwitch, trailing }: MachineHeadProps) {
  const label = <MachineLabel name={name} line={STATUS_LABELS[status]} isOnline={status === "online"} />;
  const padEnd = trailing ? "pe-10" : "pe-2.5";
  return (
    <div className="relative">
      {onSwitch ? (
        <button type="button" {...NAV_PROPS} className={cn(MACHINE_BUTTON, padEnd)} onClick={onSwitch}>
          <Icon aria-hidden className={MACHINE_ICON} strokeWidth={1.7} />
          {label}
        </button>
      ) : (
        <div className={cn(MACHINE_ROW, padEnd)}>
          <Icon aria-hidden className={MACHINE_ICON} strokeWidth={1.7} />
          {label}
        </div>
      )}
      {trailing && <span className="absolute inset-y-0 end-1 flex items-center">{trailing}</span>}
    </div>
  );
}

interface RemoveConfirmProps {
  id: string;
  machine: SavedMachine;
  onCancel: () => void;
}

function RemoveConfirm({ id, machine, onCancel }: RemoveConfirmProps) {
  const removeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => removeRef.current?.focus(), []);
  return (
    <div
      id={id}
      role="group"
      aria-label={`Remove ${machine.name}`}
      onKeyDown={stopAtEscape(onCancel)}
      className="mx-1 mb-1.5 grid gap-2.5 rounded-row p-3 shadow-[inset_0_0_0_1px_var(--line-2)]"
    >
      <p className={SMALL_TEXT}>
        <b className="mb-0.5 block text-[13.5px] font-semibold text-bright">Remove {machine.name}?</b>
        Its chats stay on that machine. You can add it again any time.
      </p>
      <div className="flex justify-end gap-1.5">
        <button type="button" {...NAV_PROPS} className={GHOST_BUTTON} onClick={onCancel}>
          Cancel
        </button>
        <button
          ref={removeRef}
          type="button"
          {...NAV_PROPS}
          className={DANGER_GHOST_BUTTON}
          onClick={() => void removeMachine(machine.id).catch(() => undefined)}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

interface SavedMachineSectionProps {
  machine: SavedMachine;
  isActive: boolean;
  onSwitch: () => void;
  children: ReactNode;
}

function SavedMachineSection({ machine, isActive, onSwitch, children }: SavedMachineSectionProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const confirmId = `remove-${machine.id}`;

  function cancel() {
    setIsConfirming(false);
    moreRef.current?.focus();
  }

  return (
    <section aria-label={machine.name}>
      <MachineHead
        icon={Server}
        name={machine.name}
        status={machine.status}
        onSwitch={isActive ? null : onSwitch}
        trailing={
          <button
            ref={moreRef}
            type="button"
            {...NAV_PROPS}
            className={ICON_BUTTON}
            aria-label={`More for ${machine.name}`}
            aria-expanded={isConfirming}
            aria-controls={isConfirming ? confirmId : undefined}
            title="More"
            onClick={() => setIsConfirming((current) => !current)}
          >
            <Ellipsis />
          </button>
        }
      />
      {isConfirming && <RemoveConfirm id={confirmId} machine={machine} onCancel={cancel} />}
      {children}
    </section>
  );
}

function iconOfFound(machine: DiscoveredMachine): LucideIcon {
  return /mac/i.test(machine.os) ? Laptop : Server;
}

interface FoundMachineRowProps {
  machine: DiscoveredMachine;
  isAdding: boolean;
  onAdopt: () => void;
}

function FoundMachineRow({ machine, isAdding, onAdopt }: FoundMachineRowProps) {
  const Icon = iconOfFound(machine);
  const line = isAdding
    ? "Adding…"
    : machine.probe === "needsToken"
      ? "On your tailnet, needs a token"
      : "On your tailnet";
  return (
    <button
      type="button"
      {...NAV_PROPS}
      className={cn(MACHINE_BUTTON, "group/found pe-2.5")}
      aria-busy={isAdding}
      disabled={isAdding}
      onClick={onAdopt}
    >
      <Icon aria-hidden className={MACHINE_ICON} strokeWidth={1.7} />
      <MachineLabel name={machine.name} line={line} isOnline={false} />
      <Plus aria-hidden className="size-4 shrink-0 text-soft group-hover/found:text-bright" strokeWidth={1.8} />
    </button>
  );
}

interface AddMachineFormProps {
  form: MachineForm;
  saved: SavedMachine[];
  onAdded: (machineId: string) => void;
  onCancel: () => void;
}

function problemWithAddress(address: string, saved: SavedMachine[]): string | null {
  if (!address) return "Type the machine’s address.";
  if (!ADDRESS_PATTERN.test(address)) return "Use letters, numbers, dots and dashes only.";
  if (saved.some((machine) => machine.address === address)) return "You already added this machine.";
  return null;
}

function AddMachineForm({ form, saved, onAdded, onCancel }: AddMachineFormProps) {
  const [values, setValues] = useState(form.values);
  const [problem, setProblem] = useState(form.problem);
  const [isAddressInvalid, setIsAddressInvalid] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const addressRef = useRef<HTMLInputElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const startsWithAddress = Boolean(form.values.address);

  useEffect(() => {
    (startsWithAddress ? tokenRef : addressRef).current?.focus();
  }, [startsWithAddress]);

  function update(key: keyof MachineDraft, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const address = values.address.trim();
    const addressProblem = problemWithAddress(address, saved);
    setIsAddressInvalid(Boolean(addressProblem));
    if (addressProblem) {
      setProblem(addressProblem);
      addressRef.current?.focus();
      return;
    }
    setProblem(null);
    setIsAdding(true);
    try {
      const added = await addMachine({
        name: values.name.trim() || address,
        address,
        token: values.token?.trim() || undefined,
      });
      onAdded(added.id);
    } catch (error) {
      setProblem(messageOf(error));
      setIsAdding(false);
    }
  }

  return (
    <form
      aria-label={form.title}
      noValidate
      className="grid gap-3 px-2 pt-1.5 pb-1"
      onSubmit={submit}
      onKeyDown={stopAtEscape(onCancel)}
    >
      <div className="grid gap-0.5">
        <b className="font-semibold text-bright">{form.title}</b>
        <p className={SMALL_TEXT}>{form.detail}</p>
      </div>
      <label className={FIELD_LABEL}>
        Address
        <input
          ref={addressRef}
          name="address"
          className={MONO_INPUT}
          placeholder="work-mbp"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={isAddressInvalid}
          aria-describedby={problem ? "add-machine-problem" : undefined}
          value={values.address}
          onChange={(event) => update("address", event.target.value)}
        />
      </label>
      <label className={FIELD_LABEL}>
        Name
        <input
          name="name"
          className={TEXT_INPUT}
          placeholder="Same as the address"
          autoComplete="off"
          spellCheck={false}
          value={values.name}
          onChange={(event) => update("name", event.target.value)}
        />
      </label>
      <label className={FIELD_LABEL}>
        Token
        <input
          ref={tokenRef}
          name="token"
          type="password"
          className={MONO_INPUT}
          placeholder="Only if it asks for one"
          autoComplete="off"
          value={values.token ?? ""}
          onChange={(event) => update("token", event.target.value)}
        />
      </label>
      {problem && (
        <p id="add-machine-problem" role="alert" className="text-[12.5px] leading-[17px] text-bad-read">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <button type="button" className={GHOST_BUTTON} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={isAdding} aria-busy={isAdding}>
          {isAdding ? "Adding…" : "Add machine"}
        </button>
      </div>
    </form>
  );
}

function useDiscovered(saved: SavedMachine[]): DiscoveredMachine[] {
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
  const savedAddresses = new Set(saved.map((machine) => machine.address));
  return discovered.filter((machine) => !savedAddresses.has(machine.dnsName));
}

const EMPTY_FORM: MachineForm = {
  title: "Add a machine",
  detail: "Type its Tailscale name. Exarch has to be running there.",
  values: { name: "", address: "", token: "" },
  problem: null,
};

function formFor(machine: DiscoveredMachine, problem: string | null): MachineForm {
  return {
    title: `Add ${machine.name}`,
    detail:
      machine.probe === "needsToken"
        ? "It asks for a token. Copy it from Exarch settings on that machine."
        : "Exarch is running there. Add a token only if it asks for one.",
    values: { name: machine.name, address: machine.dnsName, token: "" },
    problem,
  };
}

interface MachinesAndWorkspacesProps {
  workspaceTree: ReactNode;
  newWorkspace: ReactNode;
  onSwitched: () => void;
}

export function MachinesAndWorkspaces({ workspaceTree, newWorkspace, onSwitched }: MachinesAndWorkspacesProps) {
  const { activeId, saved } = useMachines();
  const discovered = useDiscovered(saved);
  const [form, setForm] = useState<MachineForm | null>(null);
  const [addingAddress, setAddingAddress] = useState<string | null>(null);
  const addRowRef = useRef<HTMLButtonElement>(null);
  const shouldFocusAddRow = useRef(false);
  const isOnThisMac = activeId === THIS_MAC;

  useEffect(() => {
    if (form || !shouldFocusAddRow.current) return;
    shouldFocusAddRow.current = false;
    addRowRef.current?.focus();
  }, [form]);

  function switchTo(machineId: string) {
    switchMachine(machineId);
    onSwitched();
  }

  function cancelForm() {
    shouldFocusAddRow.current = true;
    setForm(null);
  }

  async function adopt(machine: DiscoveredMachine) {
    if (machine.probe === "needsToken") {
      setForm(formFor(machine, null));
      return;
    }
    setAddingAddress(machine.dnsName);
    try {
      const added = await addMachine({ name: machine.name, address: machine.dnsName });
      switchTo(added.id);
    } catch (error) {
      setForm(formFor(machine, messageOf(error)));
      setAddingAddress(null);
    }
  }

  return (
    <>
      <section aria-label="This Mac">
        <MachineHead
          icon={Monitor}
          name="This Mac"
          status="online"
          onSwitch={isOnThisMac ? null : () => switchTo(THIS_MAC)}
        />
        {isOnThisMac && workspaceTree}
      </section>
      {saved.map((machine) => (
        <Fragment key={machine.id}>
          <hr className={DIVIDER} />
          <SavedMachineSection
            machine={machine}
            isActive={machine.id === activeId}
            onSwitch={() => switchTo(machine.id)}
          >
            {machine.id === activeId && workspaceTree}
          </SavedMachineSection>
        </Fragment>
      ))}
      {discovered.length > 0 && (
        <>
          <hr className={DIVIDER} />
          <section aria-label="Found on your tailnet">
            {discovered.map((machine) => (
              <FoundMachineRow
                key={machine.dnsName}
                machine={machine}
                isAdding={addingAddress === machine.dnsName}
                onAdopt={() => void adopt(machine)}
              />
            ))}
          </section>
        </>
      )}
      <hr className={DIVIDER} />
      {newWorkspace}
      {form ? (
        <>
          <hr className={DIVIDER} />
          <AddMachineForm
            key={form.values.address}
            form={form}
            saved={saved}
            onAdded={(machineId) => {
              setForm(null);
              switchTo(machineId);
            }}
            onCancel={cancelForm}
          />
        </>
      ) : (
        <button
          ref={addRowRef}
          type="button"
          {...NAV_PROPS}
          className={WORKSPACE_ROW}
          onClick={() => setForm(EMPTY_FORM)}
        >
          <Server strokeWidth={1.7} />
          Add machine
        </button>
      )}
    </>
  );
}
