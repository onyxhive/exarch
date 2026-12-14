import type { Capabilities } from "./agentEvents";

export interface CapabilityRequest {
  command: string;
  projectId: string;
  model?: string;
}

export type CapabilityDiscovery = (request: CapabilityRequest) => Promise<Capabilities>;

const DEFAULT_MODEL_KEY = "default";

function keyOf({ command, projectId, model }: CapabilityRequest): string {
  return `${command}\u0000${projectId}\u0000${model ?? DEFAULT_MODEL_KEY}`;
}

export function isLoggedIn(capabilities: Capabilities): boolean {
  return Boolean(capabilities.account.subscriptionType || capabilities.account.email);
}

export function loginProblemOf(command: string, capabilities: Capabilities): string | null {
  return isLoggedIn(capabilities) ? null : `Run \`${command} auth login\` in a terminal first`;
}

export class CapabilityCache {
  private readonly pending = new Map<string, Promise<Capabilities>>();
  private readonly discoverFresh: CapabilityDiscovery;

  constructor(discoverFresh: CapabilityDiscovery) {
    this.discoverFresh = discoverFresh;
  }

  discover(request: CapabilityRequest): Promise<Capabilities> {
    const key = keyOf(request);
    const cached = this.pending.get(key);
    if (cached) return cached;
    const pending = this.discoverFresh(request);
    this.pending.set(key, pending);
    pending.then(
      (capabilities) => {
        if (!isLoggedIn(capabilities)) this.pending.delete(key);
      },
      () => this.pending.delete(key),
    );
    return pending;
  }
}
