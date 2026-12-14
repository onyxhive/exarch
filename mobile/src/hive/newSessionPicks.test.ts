import assert from "node:assert/strict";
import { test } from "node:test";
import { isStoredRecord, NO_PICKS, rememberedPicks } from "./newSessionPicks.ts";

test("brings back every pick saved from the last new session", () => {
  const options = {
    command: "claude-lyxa",
    model: "opus",
    effort: "max",
    permissionMode: "plan",
    fastMode: true,
    ultracode: false,
    agent: "coding",
  };
  const saved = { workspaceId: "w1", projectId: "p1", options };
  assert.deepEqual(rememberedPicks(saved), saved);
});

test("drops picks the hive would refuse and keeps the rest", () => {
  const saved = {
    workspaceId: 7,
    projectId: "p1",
    options: { command: "bash", permissionMode: "dontAsk", fastMode: "yes", model: "sonnet" },
  };
  assert.deepEqual(rememberedPicks(saved), { workspaceId: null, projectId: "p1", options: { model: "sonnet" } });
});

test("starts fresh when nothing usable was saved", () => {
  assert.equal(rememberedPicks(null), NO_PICKS);
  assert.deepEqual(rememberedPicks({ options: ["opus"] }), NO_PICKS);
  assert.equal(isStoredRecord([]), false);
  assert.equal(isStoredRecord("picks"), false);
});
