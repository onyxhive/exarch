import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";

export const THIS_MAC = "this-mac";
export const MACHINE_EVENT = "machine-event";
const MACHINE_STATUS = "machine-status";
const ACTIVE_MACHINE_KEY = "exarch.activeMachine";

export type MachineStatus = "connecting" | "online" | "offline" | "restarting" | "unauthorized" | "notAllowed";

export interface HiveIdentity {
  name: string;
  version: string;
}

export interface SavedMachine {
  id: string;
  name: string;
  address: string;
  hasToken: boolean;
  status: MachineStatus;
  hive: HiveIdentity | null;
}

export type Probe = "hive" | "needsToken" | "noHive";

export interface DiscoveredMachine {
  name: string;
  dnsName: string;
  os: string;
  probe: Probe;
}

export interface MachineDraft {
  name: string;
  address: string;
  token?: string;
}

export interface MachineEventPayload {
  machineId: string;
  name: string;
  payload: unknown;
}

interface MachineStatusPayload {
  machineId: string;
  status: MachineStatus;
  hive: HiveIdentity | null;
}

export interface Machines {
  activeId: string;
  saved: SavedMachine[];
  isLoaded: boolean;
  sessions: number;
}

export const machineApi = {
  saved: () => invoke<SavedMachine[]>("saved_machines"),
  add: (draft: MachineDraft) => invoke<SavedMachine>("add_machine", { draft }),
  remove: (machineId: string) => invoke<void>("remove_machine", { machineId }),
  discover: () => invoke<DiscoveredMachine[]>("discover_machines"),
};

const listeners = new Set<() => void>();
const leavingListeners = new Set<() => void>();
const reconnectedListeners = new Set<() => void>();
let machines: Machines = {
  activeId: localStorage.getItem(ACTIVE_MACHINE_KEY) ?? THIS_MAC,
  saved: [],
  isLoaded: false,
  sessions: 0,
};

function update(change: Partial<Machines>) {
  machines = { ...machines, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function activeMachineId(): string {
  return machines.activeId;
}

export function isOnThisMac(): boolean {
  return machines.activeId === THIS_MAC;
}

export function activeMachine(): SavedMachine | null {
  return machines.saved.find((machine) => machine.id === machines.activeId) ?? null;
}

export function machineScopedKey(key: string): string {
  return isOnThisMac() ? key : `${key}@${machines.activeId}`;
}

function sessionsWhenChoosing(machineId: string): number {
  const machine = machines.saved.find((candidate) => candidate.id === machineId);
  return machine?.status === "online" ? 1 : 0;
}

function sessionsCountedWith(saved: SavedMachine[]): number {
  const active = saved.find((machine) => machine.id === machines.activeId);
  return machines.sessions === 0 && active?.status === "online" ? 1 : machines.sessions;
}

export function onLeavingMachine(listener: () => void): () => void {
  leavingListeners.add(listener);
  return () => leavingListeners.delete(listener);
}

export function onActiveMachineReconnected(listener: () => void): () => void {
  reconnectedListeners.add(listener);
  return () => reconnectedListeners.delete(listener);
}

export function chooseMachine(machineId: string) {
  if (machineId === machines.activeId) return;
  leavingListeners.forEach((listener) => listener());
  localStorage.setItem(ACTIVE_MACHINE_KEY, machineId);
  update({ activeId: machineId, sessions: sessionsWhenChoosing(machineId) });
}

function receiveStatus({ machineId, status, hive }: MachineStatusPayload) {
  const previous = machines.saved.find((machine) => machine.id === machineId);
  if (!previous) {
    void reloadMachines().catch(() => undefined);
    return;
  }
  const saved = machines.saved.map((machine) => (machine.id === machineId ? { ...machine, status, hive } : machine));
  const hasComeOnline = machineId === machines.activeId && status === "online" && previous.status !== "online";
  const isReconnection = hasComeOnline && machines.sessions > 0;
  update({ saved, sessions: hasComeOnline ? machines.sessions + 1 : machines.sessions });
  if (isReconnection) reconnectedListeners.forEach((listener) => listener());
}

function adopt(saved: SavedMachine[]) {
  const isActiveKnown = machines.activeId === THIS_MAC || saved.some((machine) => machine.id === machines.activeId);
  update({ saved, isLoaded: true, sessions: sessionsCountedWith(saved) });
  if (!isActiveKnown) chooseMachine(THIS_MAC);
}

export async function reloadMachines(): Promise<void> {
  const saved = await machineApi.saved();
  update({ saved, sessions: sessionsCountedWith(saved) });
}

export async function addMachine(draft: MachineDraft): Promise<SavedMachine> {
  const added = await machineApi.add(draft);
  await reloadMachines();
  return added;
}

export async function removeMachine(machineId: string): Promise<void> {
  if (machineId === machines.activeId) chooseMachine(THIS_MAC);
  await machineApi.remove(machineId);
  await reloadMachines();
}

export function watchMachines() {
  void listen<MachineStatusPayload>(MACHINE_STATUS, ({ payload }) => receiveStatus(payload));
  machineApi.saved().then(adopt, () => adopt([]));
}

function reconnectionsOf(state: Machines): number {
  return state.activeId === THIS_MAC ? 0 : Math.max(state.sessions - 1, 0);
}

export function useReconnections(): number {
  return useSyncExternalStore(subscribe, () => reconnectionsOf(machines));
}

function sendBlockedReasonOf(state: Machines): string | undefined {
  const machine = state.saved.find((candidate) => candidate.id === state.activeId);
  if (state.activeId === THIS_MAC || machine?.status === "online") return undefined;
  return `Reconnecting to ${machine?.name ?? "the other machine"}`;
}

export function isActiveMachineOnline(): boolean {
  return sendBlockedReasonOf(machines) === undefined;
}

export function useSendBlockedReason(): string | undefined {
  return useSyncExternalStore(subscribe, () => sendBlockedReasonOf(machines));
}

export function useMachines(): Machines {
  return useSyncExternalStore(subscribe, () => machines);
}
