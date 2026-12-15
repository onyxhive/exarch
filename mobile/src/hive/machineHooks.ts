import { use, useCallback, useEffect, useState } from "react";
import type { UsageCosts } from "@desktop/usageCosts";
import type { UsageReport } from "@desktop/planUsage";
import { AwakeContext } from "./AwakeContext";
import type { HiveClient } from "./client";
import { cacheKeyOf, clientFor, errorMessage, useHiveStatus } from "./connections";
import { readCached, writeCached } from "./deviceCache";
import { MACHINE_HEALTH, type MachineHealth } from "./machineHealth";
import { useSavedHives, type SavedHive } from "./savedHives";
import type { MachineCosts } from "./usageCosts";
import { isUsageCosts, isUsageReport } from "./usageReadings";

export const USAGE_COSTS = "usage_costs";
const PLAN_USAGE = "plan_usage";
const NO_ARGS = "{}";

export interface Reading<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
  reload: () => void;
}

export interface MachineCostsReading {
  machines: HiveCosts[];
  missing: string[];
  isLoading: boolean;
  reload: () => void;
}

interface KeptReading {
  readonly data: unknown;
  readonly askedAt: number;
}

const FRESH_FOR_MS = 30_000;
const NEVER = 0;
const SAVED_READINGS: Readonly<Record<string, (value: unknown) => boolean>> = {
  [USAGE_COSTS]: isUsageCosts,
  [PLAN_USAGE]: isUsageReport,
};
const keptReadings = new WeakMap<HiveClient, Map<string, KeptReading>>();

function readingsOf(client: HiveClient): Map<string, KeptReading> {
  const readings = keptReadings.get(client) ?? new Map<string, KeptReading>();
  keptReadings.set(client, readings);
  return readings;
}

function readingKeyOf(cmd: string, argsKey: string): string {
  return `${cmd}:${argsKey}`;
}

function savedReadingKey(client: HiveClient, readingKey: string): string {
  return `${cacheKeyOf(client)}:reading:${readingKey}`;
}

function knownReading<T>(client: HiveClient, cmd: string, argsKey = NO_ARGS): T | null {
  const readingKey = readingKeyOf(cmd, argsKey);
  const readings = readingsOf(client);
  const kept = readings.get(readingKey);
  if (kept) return kept.data as T | null;
  const isSaved = SAVED_READINGS[cmd];
  const saved = isSaved ? readCached(savedReadingKey(client, readingKey), (value): value is T => isSaved(value)) : null;
  readings.set(readingKey, { data: saved, askedAt: NEVER });
  return saved;
}

async function loadReading<T>(client: HiveClient, cmd: string, argsKey = NO_ARGS): Promise<T> {
  const readingKey = readingKeyOf(cmd, argsKey);
  const data = await client.call<T>(cmd, JSON.parse(argsKey));
  readingsOf(client).set(readingKey, { data, askedAt: Date.now() });
  if (cmd in SAVED_READINGS) writeCached(savedReadingKey(client, readingKey), JSON.stringify(data));
  return data;
}

function isFresh(client: HiveClient, readingKey: string): boolean {
  return Date.now() - (readingsOf(client).get(readingKey)?.askedAt ?? NEVER) < FRESH_FOR_MS;
}

function expireReadings(client: HiveClient): void {
  const readings = readingsOf(client);
  readings.forEach(({ data }, readingKey) => readings.set(readingKey, { data, askedAt: NEVER }));
}

export function useReading<T>(client: HiveClient, cmd: string, args: Record<string, unknown> = {}): Reading<T> {
  const status = useHiveStatus(client);
  const isAwake = use(AwakeContext);
  const argsKey = JSON.stringify(args);
  const [data, setData] = useState<T | null>(() => knownReading<T>(client, cmd, argsKey));
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (status !== "online") return expireReadings(client);
    if (!isAwake) return;
    if (isFresh(client, readingKeyOf(cmd, argsKey))) return setData(() => knownReading<T>(client, cmd, argsKey));
    let isCurrent = true;
    setIsLoading(true);
    loadReading<T>(client, cmd, argsKey)
      .then(
        (result) => {
          if (!isCurrent) return;
          setData(() => result);
          setError(null);
        },
        (failure) => isCurrent && setError(errorMessage(failure)),
      )
      .finally(() => isCurrent && setIsLoading(false));
    return () => {
      isCurrent = false;
    };
  }, [client, cmd, argsKey, isAwake, status, reloads]);

  const reload = useCallback(() => {
    expireReadings(client);
    setReloads((count) => count + 1);
  }, [client]);
  return { data, error, isLoading, reload };
}

export function useMachineHealth(client: HiveClient): Reading<MachineHealth> {
  return useReading<MachineHealth>(client, MACHINE_HEALTH);
}

export function useUsageCosts(client: HiveClient): Reading<UsageCosts> {
  return useReading<UsageCosts>(client, USAGE_COSTS);
}

export function usePlanUsage(client: HiveClient, command: string): Reading<UsageReport> {
  return useReading<UsageReport>(client, PLAN_USAGE, { command });
}

type HiveCosts = MachineCosts & { hiveId: string };

function hiveCosts(hive: SavedHive, costs: UsageCosts | null): HiveCosts | null {
  return costs && { hiveId: hive.id, machine: hive.name, costs };
}

function savedCostsOf(hive: SavedHive): HiveCosts | null {
  const client = clientFor(hive);
  return client.currentStatus() === "online" ? hiveCosts(hive, knownReading<UsageCosts>(client, USAGE_COSTS)) : null;
}

async function costsOf(hive: SavedHive): Promise<HiveCosts | null> {
  const client = clientFor(hive);
  if (client.currentStatus() !== "online") return null;
  try {
    return hiveCosts(hive, await loadReading<UsageCosts>(client, USAGE_COSTS));
  } catch {
    return null;
  }
}

function useOnlineHiveKey(hives: SavedHive[]): string {
  const [key, setKey] = useState("");
  useEffect(() => {
    const measure = () =>
      setKey(
        hives
          .filter((hive) => clientFor(hive).currentStatus() === "online")
          .map((hive) => hive.id)
          .join(","),
      );
    measure();
    const unsubscribes = hives.map((hive) => clientFor(hive).onStatusChange(measure));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [hives]);
  return key;
}

export function useAllMachineCosts(): MachineCostsReading {
  const hives = useSavedHives();
  const onlineKey = useOnlineHiveKey(hives);
  const [machines, setMachines] = useState(() => hives.map(savedCostsOf).filter((machine) => machine !== null));
  const [isLoading, setIsLoading] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    setIsLoading(true);
    void Promise.all(hives.map(costsOf)).then((found) => {
      if (!isCurrent) return;
      setMachines(found.filter((machine) => machine !== null));
      setIsLoading(false);
    });
    return () => {
      isCurrent = false;
    };
  }, [hives, onlineKey, reloads]);

  const counted = new Set(machines.map((machine) => machine.hiveId));
  const missing = hives.filter((hive) => !counted.has(hive.id)).map((hive) => hive.name);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  return { machines, missing, isLoading, reload };
}
