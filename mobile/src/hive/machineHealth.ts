export type VolumeRole = "data" | "projects";
export type HealthTone = "ok" | "warning" | "critical";

export interface Volume {
  mountPoint: string;
  totalBytes: number;
  availableBytes: number;
  roles: VolumeRole[];
}

export interface CliVersion {
  command: string;
  version: string | null;
  problem: string | null;
}

export interface MachineHealth {
  checkedAt: number;
  cpuPercent: number;
  loadAverage: { one: number; five: number; fifteen: number };
  memory: { totalBytes: number; usedBytes: number };
  volumes: Volume[];
  machineUptimeSecs: number;
  hiveUptimeSecs: number;
  hiveVersion: string;
  runningAgents: number;
  cliVersions: CliVersion[];
}

export const MACHINE_HEALTH = "machine_health";
export const RESTART_HIVE = "restart_hive";

const WARNING_PERCENT = 80;
const CRITICAL_PERCENT = 90;
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"];
const BYTES_PER_UNIT = 1024;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;
const TONE_RANK: Record<HealthTone, number> = { ok: 0, warning: 1, critical: 2 };

function percentOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function memoryPercent(health: MachineHealth): number {
  return percentOf(health.memory.usedBytes, health.memory.totalBytes);
}

export function volumeUsedPercent(volume: Volume): number {
  return percentOf(volume.totalBytes - volume.availableBytes, volume.totalBytes);
}

export function fullestVolume(health: MachineHealth): Volume | null {
  return health.volumes.reduce<Volume | null>(
    (fullest, volume) => (!fullest || volumeUsedPercent(volume) > volumeUsedPercent(fullest) ? volume : fullest),
    null,
  );
}

export function toneOfPercent(percent: number): HealthTone {
  if (percent >= CRITICAL_PERCENT) return "critical";
  if (percent >= WARNING_PERCENT) return "warning";
  return "ok";
}

export function healthTone(health: MachineHealth): HealthTone {
  const fullest = fullestVolume(health);
  const percents = [health.cpuPercent, memoryPercent(health), fullest ? volumeUsedPercent(fullest) : 0];
  return percents.map(toneOfPercent).reduce((worst, tone) => (TONE_RANK[tone] > TONE_RANK[worst] ? tone : worst), "ok");
}

export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
}

export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / SECONDS_PER_DAY);
  const hours = Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function agentsLabel(count: number): string {
  if (count === 0) return "No agents working";
  return count === 1 ? "1 agent working" : `${count} agents working`;
}

export function healthSummary(health: MachineHealth): string {
  const fullest = fullestVolume(health);
  const parts = [`CPU ${Math.round(health.cpuPercent)}%`, `Memory ${memoryPercent(health)}%`];
  if (fullest) parts.push(`Disk ${volumeUsedPercent(fullest)}%`);
  return parts.join(" · ");
}

export interface RestartPrompt {
  title: string;
  message: string;
  force: boolean;
}

const QUIET_RESTART_MESSAGE = "The hive stops and starts again. This phone reconnects on its own.";

export function restartPrompt(machine: string, runningAgents: number): RestartPrompt {
  if (runningAgents === 0) return { title: `Restart ${machine}?`, message: QUIET_RESTART_MESSAGE, force: false };
  const agents = runningAgents === 1 ? "1 agent is" : `${runningAgents} agents are`;
  return {
    title: `Restart ${machine} now?`,
    message: `${agents} mid-turn. Restarting stops them; you can resume those chats after.`,
    force: true,
  };
}
