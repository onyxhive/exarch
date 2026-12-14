export interface TailnetMachine {
  name: string;
  dnsName: string;
  ip: string | null;
  os: string;
  online: boolean;
  tags: string[];
}

export type ProbeResult = "hive" | "needsToken" | "noHive";

export type MachineState = "checking" | ProbeResult | "offline";

const UNAUTHORIZED_CLOSE_CODE = 4401;
const PHONE_SYSTEMS = new Set(["android", "ios"]);
const SCHEME_PATTERN = /^[a-z]+:\/\//;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function machineOf(value: unknown): TailnetMachine | null {
  if (!isRecord(value)) return null;
  const { name, dnsName, ip, os, online, tags } = value;
  if (typeof name !== "string" || typeof dnsName !== "string" || dnsName.trim() === "") return null;
  if (typeof os !== "string" || typeof online !== "boolean") return null;
  if (ip !== null && ip !== undefined && typeof ip !== "string") return null;
  const tagList = Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string") : [];
  return { name, dnsName: dnsName.toLowerCase(), ip: ip ?? null, os, online, tags: tagList };
}

function isPhone(machine: TailnetMachine): boolean {
  return PHONE_SYSTEMS.has(machine.os.toLowerCase());
}

export function parseMachines(data: unknown): TailnetMachine[] {
  if (!Array.isArray(data)) return [];
  return data.map(machineOf).filter((machine): machine is TailnetMachine => machine !== null && !isPhone(machine));
}

export function mergeMachines(lists: TailnetMachine[][]): TailnetMachine[] {
  const merged = new Map<string, TailnetMachine>();
  for (const machine of lists.flat()) {
    const known = merged.get(machine.dnsName);
    if (!known || (machine.online && !known.online)) merged.set(machine.dnsName, machine);
  }
  return [...merged.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function hostOf(address: string): string {
  const rest = address.trim().toLowerCase().replace(SCHEME_PATTERN, "");
  return rest.split("/")[0].replace(/:\d+$/, "").replace(/\.$/, "");
}

export function isSameMachine(address: string, machine: TailnetMachine): boolean {
  const host = hostOf(address);
  return host === machine.dnsName || host === machine.dnsName.split(".")[0] || host === machine.ip;
}

export function probeResultOfClose(code: number): ProbeResult {
  return code === UNAUTHORIZED_CLOSE_CODE ? "needsToken" : "noHive";
}

export function machineStateOf(machine: TailnetMachine, probe: ProbeResult | undefined): MachineState {
  if (!machine.online) return "offline";
  return probe ?? "checking";
}
