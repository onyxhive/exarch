import assert from "node:assert/strict";
import { test } from "node:test";
import type { Capabilities } from "@desktop/agentEvents";
import { CapabilityCache, loginProblemOf, type CapabilityRequest } from "../../../src/capabilityCache.ts";
import { MAIN_AGENT, pickAgent } from "../../../src/agentTypes.ts";
import {
  agentTypeOptions,
  reasoningChangeOf,
  reasoningOptions,
  reasoningValueOf,
  speedOf,
  ULTRACODE_CHOICE,
} from "./options.ts";

const CODING = { name: "coding", description: "Implements a task" };

function capabilities(email: string | null): Capabilities {
  return {
    commands: [],
    agents: [CODING],
    models: [],
    account: { email, organization: null, subscriptionType: null },
    ultracodeAvailable: false,
  };
}

function countingCache(answer: () => Promise<Capabilities>) {
  const requests: CapabilityRequest[] = [];
  const cache = new CapabilityCache((request) => {
    requests.push(request);
    return answer();
  });
  return { cache, requests };
}

test("asks the hive once per account, project and model", async () => {
  const { cache, requests } = countingCache(() => Promise.resolve(capabilities("me@example.com")));
  await cache.discover({ command: "claude", projectId: "p1" });
  await cache.discover({ command: "claude", projectId: "p1", model: "default" });
  await cache.discover({ command: "claude-lyxa", projectId: "p1" });
  await cache.discover({ command: "claude", projectId: "p1", model: "opus" });
  assert.deepEqual(
    requests.map(({ command, model }) => `${command}:${model ?? ""}`),
    ["claude:", "claude-lyxa:", "claude:opus"],
  );
});

test("asks again after a failure or a logged-out account", async () => {
  const { cache, requests } = countingCache(() => Promise.reject(new Error("offline")));
  await assert.rejects(cache.discover({ command: "claude", projectId: "p1" }));
  await assert.rejects(cache.discover({ command: "claude", projectId: "p1" }));
  const loggedOut = countingCache(() => Promise.resolve(capabilities(null)));
  const first = await loggedOut.cache.discover({ command: "claude", projectId: "p1" });
  await loggedOut.cache.discover({ command: "claude", projectId: "p1" });
  assert.equal(requests.length, 2);
  assert.equal(loggedOut.requests.length, 2);
  assert.equal(loginProblemOf("claude", first), "Run `claude auth login` in a terminal first");
});

test("keeps the chosen agent only while the account offers it", () => {
  assert.equal(pickAgent([CODING], "coding"), "coding");
  assert.equal(pickAgent([], "coding"), MAIN_AGENT);
  assert.deepEqual(
    agentTypeOptions([CODING]).map((option) => option.value),
    [MAIN_AGENT, "coding"],
  );
});

test("offers ultracode as a reasoning level only where the model allows it", () => {
  assert.deepEqual(
    reasoningOptions(["low", "high"], false).map((option) => option.value),
    ["low", "high"],
  );
  assert.deepEqual(
    reasoningOptions(["high"], true).map((option) => option.value),
    ["high", ULTRACODE_CHOICE],
  );
  assert.equal(reasoningValueOf("high", true), ULTRACODE_CHOICE);
  assert.equal(reasoningValueOf("high", false), "high");
  assert.deepEqual(reasoningChangeOf(ULTRACODE_CHOICE), { ultracode: true });
  assert.deepEqual(reasoningChangeOf("max"), { effort: "max", ultracode: false });
  assert.equal(speedOf(true), "fast");
});
