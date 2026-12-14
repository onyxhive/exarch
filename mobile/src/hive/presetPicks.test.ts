import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionPreset } from "@desktop/presets";
import { launchOfPreset, presetDraftOf } from "./presetPicks.ts";

const OPTIONS = {
  command: "claude-lyxa",
  model: "opus",
  effort: "max",
  permissionMode: "plan" as const,
  fastMode: true,
  ultracode: false,
  agent: "coding",
};

test("starts a session with every pick and the prompt one preset holds", () => {
  const preset: SessionPreset = {
    id: "p1",
    name: "Review",
    workspaceId: "w1",
    projectId: "pr1",
    options: OPTIONS,
    prompt: "Review the open PR",
  };
  const launch = { workspaceId: "w1", projectId: "pr1", options: OPTIONS, prompt: "Review the open PR" };
  assert.deepEqual(launchOfPreset(preset), launch);
  assert.equal(launchOfPreset({ ...preset, prompt: null }).prompt, "");
});

test("saves the current picks with a trimmed name and keeps the prompt only when there is one", () => {
  const source = { name: "  Review ", projectId: "pr1", options: OPTIONS, prompt: "  Look at main  " };
  const draft = { name: "Review", projectId: "pr1", options: OPTIONS, prompt: "Look at main" };
  assert.deepEqual(presetDraftOf(source), draft);
  assert.equal(presetDraftOf({ ...source, prompt: "   " }).prompt, null);
});
