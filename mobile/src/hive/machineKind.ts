export type MachineKind = "desktop" | "laptop" | "server";

const LAPTOP_PATTERN = /book|laptop|\bmbp\b|\bmba\b|thinkpad|travel/i;
const SERVER_SYSTEM = "linux";

export function machineKindOf(name: string, system: string | undefined): MachineKind {
  if (LAPTOP_PATTERN.test(name)) return "laptop";
  return system?.toLowerCase() === SERVER_SYSTEM ? "server" : "desktop";
}
