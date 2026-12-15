import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem, Subagent } from "@desktop/types";
import { agentElapsedMs, chatAgents } from "./chatAgents.ts";

const LISTED: Subagent = {
  toolUseId: "a1",
  agentType: "scout",
  description: "Map the code",
  status: "running",
  lastTool: "Read",
  summary: null,
  startedAt: "2026-12-15T10:00:00.000Z",
  lastActivityAt: "2026-12-15T10:01:00.000Z",
};

function feedAgent(changes: Record<string, unknown>): FeedItem {
  return {
    id: "i1",
    kind: "subagent",
    toolUseId: "a1",
    agentType: "scout",
    description: "Map the code",
    status: "running",
    lastTool: null,
    summary: null,
    steps: [],
    ...changes,
  } as FeedItem;
}

test("joins the listed times with the live steps", () => {
  const [agent] = chatAgents([feedAgent({ steps: [{ id: "s1" }] })], [LISTED]);
  assert.equal(agent.title, "Map the code");
  assert.equal(agent.startedAt, Date.parse("2026-12-15T10:00:00.000Z"));
  assert.equal(agent.lastTool, "Read");
  assert.equal(agent.steps.length, 1);
});

test("an agent needs approval when one of its steps is waiting", () => {
  const permission = { id: "i2", kind: "permission", toolUseId: "s1" } as FeedItem;
  const [agent] = chatAgents([feedAgent({ steps: [{ id: "s1" }] }), permission], [LISTED]);
  assert.equal(agent.needsApproval, true);
});

test("a finish seen live wins over an older list", () => {
  const [agent] = chatAgents([feedAgent({ status: "completed", summary: "Mapped" })], [LISTED]);
  assert.equal(agent.status, "completed");
  assert.equal(agent.summary, "Mapped");
});

test("keeps agents that are only listed or only live, titled by type when unnamed", () => {
  const agents = chatAgents([feedAgent({ toolUseId: "a2", description: "" })], [LISTED]);
  assert.deepEqual(
    agents.map((agent) => [agent.id, agent.title]),
    [
      ["a1", "Map the code"],
      ["a2", "scout"],
    ],
  );
});

test("time counts up while running and stops at the last activity", () => {
  const now = Date.parse("2026-12-15T10:05:00.000Z");
  const [running] = chatAgents([], [LISTED]);
  const [finished] = chatAgents([], [{ ...LISTED, status: "completed" }]);
  assert.equal(agentElapsedMs(running, now), 300_000);
  assert.equal(agentElapsedMs(finished, now), 60_000);
});
