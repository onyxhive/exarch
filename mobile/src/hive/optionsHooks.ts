import { useEffect, useState } from "react";
import type { Capabilities } from "@desktop/agentEvents";
import { CapabilityCache, loginProblemOf } from "../../../src/capabilityCache.ts";
import type { HiveClient } from "./client";
import { errorMessage, useHiveStatus } from "./connections";

const DISCOVER_COMMAND = "discover_capabilities";

export interface CapabilityState {
  capabilities: Capabilities | null;
  problem: string | null;
  isLoading: boolean;
}

const LOADING: CapabilityState = { capabilities: null, problem: null, isLoading: true };
const IDLE: CapabilityState = { capabilities: null, problem: null, isLoading: false };
const caches = new WeakMap<HiveClient, CapabilityCache>();

function cacheOf(client: HiveClient): CapabilityCache {
  const existing = caches.get(client);
  if (existing) return existing;
  const created = new CapabilityCache((request) => client.call<Capabilities>(DISCOVER_COMMAND, { ...request }));
  caches.set(client, created);
  return created;
}

export function useHiveCapabilities(client: HiveClient, command: string, projectId: string | undefined) {
  const status = useHiveStatus(client);
  const [state, setState] = useState<CapabilityState>(IDLE);

  useEffect(() => {
    if (!projectId || status !== "online") {
      setState(IDLE);
      return;
    }
    setState(LOADING);
    let isCurrent = true;
    cacheOf(client)
      .discover({ command, projectId })
      .then(
        (capabilities) =>
          isCurrent && setState({ capabilities, problem: loginProblemOf(command, capabilities), isLoading: false }),
        (failure) => isCurrent && setState({ capabilities: null, problem: errorMessage(failure), isLoading: false }),
      );
    return () => {
      isCurrent = false;
    };
  }, [client, command, projectId, status]);

  return state;
}

export function useHiveUltracode(client: HiveClient, command: string, projectId: string | undefined, model: string) {
  const status = useHiveStatus(client);
  const [isAvailable, setIsAvailable] = useState(false);

  useEffect(() => {
    setIsAvailable(false);
    if (!projectId || status !== "online") return;
    let isCurrent = true;
    cacheOf(client)
      .discover({ command, projectId, model })
      .then(
        (capabilities) => isCurrent && setIsAvailable(capabilities.ultracodeAvailable),
        () => isCurrent && setIsAvailable(false),
      );
    return () => {
      isCurrent = false;
    };
  }, [client, command, projectId, model, status]);

  return isAvailable;
}
