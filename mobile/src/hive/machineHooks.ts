import { useCallback, useEffect, useState } from "react";
import type { UsageCosts } from "@desktop/usageCosts";
import type { UsageReport } from "@desktop/planUsage";
import type { HiveClient } from "./client";
import { clientFor, errorMessage, useHiveStatus } from "./connections";
import { MACHINE_HEALTH, type MachineHealth } from "./machineHealth";
import { useSavedHives, type SavedHive } from "./savedHives";
import type { MachineCosts } from "./usageCosts";

export const USAGE_COSTS = "usage_costs";
const PLAN_USAGE = "plan_usage";

export interface Reading<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
  reload: () => void;
}

export interface MachineCostsReading {
  machines: (MachineCosts & { hiveId: string })[];
  missing: string[];
  isLoading: boolean;
  reload: () => void;
}

const lastReadings = new WeakMap<HiveClient, Map<string, unknown>>();

function readingsOf(client: HiveClient): Map<string, unknown> {
  const readings = lastReadings.get(client) ?? new Map<string, unknown>();
  lastReadings.set(client, readings);
  return readings;
}

export function useReading<T>(client: HiveClient, cmd: string, args: Record<string, unknown> = {}): Reading<T> {
  const status = useHiveStatus(client);
  const argsKey = JSON.stringify(args);
  const readingKey = `${cmd}:${argsKey}`;
  const [data, setData] = useState<T | null>(() => (readingsOf(client).get(readingKey) as T | undefined) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (status !== "online") return;
    let isCurrent = true;
    setIsLoading(true);
    client
      .call<T>(cmd, JSON.parse(argsKey))
      .then(
        (result) => {
          readingsOf(client).set(readingKey, result);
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
  }, [client, cmd, argsKey, readingKey, status, reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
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

async function costsOf(hive: SavedHive): Promise<(MachineCosts & { hiveId: string }) | null> {
  const client = clientFor(hive);
  if (client.currentStatus() !== "online") return null;
  try {
    return { hiveId: hive.id, machine: hive.name, costs: await client.call<UsageCosts>(USAGE_COSTS) };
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
  const [machines, setMachines] = useState<MachineCostsReading["machines"]>([]);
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
  return { machines, missing, isLoading: isLoading, reload };
}
