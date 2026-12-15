import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentsLabel,
  formatBytes,
  formatUptime,
  fullestVolume,
  healthSummary,
  healthTone,
  restartPrompt,
  type MachineHealth,
} from "./machineHealth.ts";

const GB = 1024 ** 3;

function health(change: Partial<MachineHealth> = {}): MachineHealth {
  return {
    checkedAt: 1,
    cpuPercent: 12.4,
    loadAverage: { one: 0.5, five: 0.4, fifteen: 0.3 },
    memory: { totalBytes: 16 * GB, usedBytes: 8 * GB },
    volumes: [
      { mountPoint: "/", totalBytes: 100 * GB, availableBytes: 70 * GB, roles: ["data"] },
      { mountPoint: "/srv", totalBytes: 100 * GB, availableBytes: 15 * GB, roles: ["projects"] },
    ],
    machineUptimeSecs: 90_000,
    hiveUptimeSecs: 120,
    hiveVersion: "0.10.0",
    runningAgents: 0,
    cliVersions: [],
    ...change,
  };
}

test("sums up cpu, memory and the fullest volume in one line", () => {
  assert.equal(healthSummary(health()), "CPU 12% · Memory 50% · Disk 85%");
  assert.equal(fullestVolume(health())?.mountPoint, "/srv");
  assert.equal(healthSummary(health({ volumes: [] })), "CPU 12% · Memory 50%");
});

test("takes the worst of cpu, memory and disk as the machine's tone", () => {
  assert.equal(healthTone(health({ volumes: [] })), "ok");
  assert.equal(healthTone(health()), "warning");
  assert.equal(healthTone(health({ cpuPercent: 95 })), "critical");
  assert.equal(healthTone(health({ memory: { totalBytes: 0, usedBytes: 0 }, volumes: [] })), "ok");
});

test("formats sizes, uptime and agent counts in plain words", () => {
  assert.deepEqual([512, 1536, 5 * GB, 250 * GB, 3 * 1024 * GB].map(formatBytes), [
    "512 B",
    "1.5 KB",
    "5.0 GB",
    "250 GB",
    "3.0 TB",
  ]);
  assert.deepEqual([59, 3_700, 90_000].map(formatUptime), ["0m", "1h 1m", "1d 1h"]);
  assert.deepEqual([0, 1, 3].map(agentsLabel), ["No agents working", "1 agent working", "3 agents working"]);
});

test("asks for a forced restart only while agents are mid-turn", () => {
  assert.equal(restartPrompt("exarch", 0).force, false);
  const busy = restartPrompt("exarch", 2);
  assert.equal(busy.force, true);
  assert.match(busy.message, /^2 agents are mid-turn/);
});
