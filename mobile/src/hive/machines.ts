import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { helloIdentityOf, openWebSocket, socketUrlOf, type HiveClient, type HiveSocket } from "./client";
import { clientFor } from "./connections";
import {
  hostOf,
  isSameMachine,
  mergeMachines,
  parseMachines,
  probeResultOfClose,
  type ProbeResult,
  type TailnetMachine,
} from "./discovery";
import { newHiveId, saveHive, savedHives, type SavedHive } from "./savedHives";

export interface Discovery {
  machines: TailnetMachine[];
  probes: Record<string, ProbeResult>;
  isRefreshing: boolean;
}

const CACHE_KEY = "machines";
const LIST_MACHINES = "list_machines";
const PROBE_TIMEOUT_MS = 3000;
const ONLINE_WAIT_MS = 5000;
const NO_TOKEN = "";
const listeners = new Set<() => void>();

function readCachedMachines(): TailnetMachine[] {
  const stored = SecureStore.getItem(CACHE_KEY);
  if (!stored) return [];
  try {
    return parseMachines(JSON.parse(stored));
  } catch {
    return [];
  }
}

let discovery: Discovery = { machines: readCachedMachines(), probes: {}, isRefreshing: false };

function update(change: Partial<Discovery>): void {
  discovery = { ...discovery, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDiscovery(): Discovery {
  return useSyncExternalStore(subscribe, () => discovery);
}

export function savedHiveFor(machine: TailnetMachine): SavedHive | undefined {
  return savedHives().find((hive) => isSameMachine(hive.address, machine));
}

export function probeHive(address: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    let isSettled = false;
    let socket: HiveSocket | null = null;
    const settle = (result: ProbeResult) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timer);
      socket?.close();
      resolve(result);
    };
    const timer = setTimeout(() => settle("noHive"), PROBE_TIMEOUT_MS);
    socket = openWebSocket(socketUrlOf(address), NO_TOKEN, {
      onMessage: (text) => helloIdentityOf(text) && settle("hive"),
      onClose: (code) => settle(probeResultOfClose(code)),
    });
  });
}

function whenOnline(client: HiveClient): Promise<boolean> {
  if (client.currentStatus() === "online") return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (isOnline: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(isOnline);
    };
    const timer = setTimeout(() => finish(false), ONLINE_WAIT_MS);
    const unsubscribe = client.onStatusChange(() => client.currentStatus() === "online" && finish(true));
  });
}

async function machinesKnownBy(hive: SavedHive): Promise<TailnetMachine[]> {
  const client = clientFor(hive);
  if (!(await whenOnline(client))) return [];
  try {
    return parseMachines(await client.call<unknown>(LIST_MACHINES));
  } catch {
    return [];
  }
}

function adoptHive(machine: TailnetMachine): Promise<void> {
  return saveHive({ id: newHiveId(), name: machine.name, address: machine.dnsName, token: NO_TOKEN });
}

async function probeUnsaved(machines: TailnetMachine[]): Promise<Record<string, ProbeResult>> {
  const candidates = machines.filter((machine) => machine.online && !savedHiveFor(machine));
  const probed = candidates.map(async (machine) => ({ machine, result: await probeHive(machine.dnsName) }));
  const results = await Promise.all(probed);
  for (const { machine, result } of results) {
    if (result === "hive" && !savedHiveFor(machine)) await adoptHive(machine);
  }
  return Object.fromEntries(results.map(({ machine, result }) => [machine.dnsName, result]));
}

async function rememberMachines(machines: TailnetMachine[]): Promise<void> {
  await SecureStore.setItemAsync(CACHE_KEY, JSON.stringify(machines));
}

export async function refreshMachines(): Promise<void> {
  if (discovery.isRefreshing) return;
  update({ isRefreshing: true });
  try {
    const found = mergeMachines(await Promise.all(savedHives().map(machinesKnownBy)));
    const machines = found.length > 0 ? found : discovery.machines;
    if (found.length > 0) await rememberMachines(found);
    update({ machines });
    update({ probes: await probeUnsaved(machines) });
  } finally {
    update({ isRefreshing: false });
  }
}

export async function connectFirstHive(address: string): Promise<ProbeResult> {
  const result = await probeHive(address);
  if (result !== "hive") return result;
  await saveHive({ id: newHiveId(), name: hostOf(address).split(".")[0], address: address.trim(), token: NO_TOKEN });
  void refreshMachines();
  return result;
}
