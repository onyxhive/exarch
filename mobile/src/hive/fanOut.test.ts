import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeTally,
  INTERRUPTED_PROBLEM,
  isFanOutGroupList,
  newGroup,
  promptFor,
  RECENT_GROUP_LIMIT,
  restoredGroup,
  startRun,
  withChatState,
  withGroupRemembered,
  withRetryStarting,
  withoutGroup,
  withRunProgress,
  type FanOutGroup,
  type RunTarget,
} from "./fanOut.ts";
import type { ChatCaller } from "./singleChat.ts";

const OPTIONS = {
  command: "claude",
  model: "opus",
  effort: "high",
  permissionMode: "default",
  fastMode: false,
  ultracode: false,
  agent: "main",
} as const;

function targetOn(hiveId: string, extra = ""): RunTarget {
  return {
    hiveId,
    hiveName: `Machine ${hiveId}`,
    workspaceId: "w1",
    projectId: `p-${hiveId}`,
    projectName: "app",
    options: { ...OPTIONS },
    extra,
  };
}

function groupOn(...hiveIds: string[]): FanOutGroup {
  const targets = hiveIds.map((hiveId) => targetOn(hiveId));
  return newGroup({ id: "g1", title: "Fix tests", prompt: "  Fix tests  ", createdAt: 1, targets });
}

interface Call {
  cmd: string;
  args: Record<string, unknown>;
}

function hiveAnswering(answers: Record<string, () => unknown>) {
  const calls: Call[] = [];
  const caller: ChatCaller = {
    call: async <T>(cmd: string, args: Record<string, unknown> = {}) => {
      calls.push({ cmd, args });
      return answers[cmd]() as T;
    },
  };
  return { caller, calls };
}

const refused = (message: string) => () => {
  throw new Error(message);
};

test("adds the per-machine line under the shared prompt", () => {
  assert.equal(promptFor(" Fix tests ", ""), "Fix tests");
  assert.equal(promptFor("Fix tests", "  only the api  "), "Fix tests\n\nonly the api");
});

test("starts every machine in the starting state with a trimmed prompt", () => {
  const group = groupOn("a", "b");
  assert.equal(group.prompt, "Fix tests");
  assert.deepEqual(
    group.runs.map((run) => run.progress),
    [{ phase: "starting" }, { phase: "starting" }],
  );
});

test("creates the chat and sends the prompt with the machine's extra line", async () => {
  const hive = hiveAnswering({ create_chat: () => ({ id: "c1" }), send_message: () => null });
  const group = newGroup({ id: "g1", title: "Fix", prompt: "Fix", createdAt: 1, targets: [targetOn("a", "api")] });
  const progress = await startRun(hive.caller, group, group.runs[0]);
  assert.deepEqual(progress, { phase: "started", chatId: "c1", section: "running" });
  assert.deepEqual(hive.calls[0], {
    cmd: "create_chat",
    args: { draft: { ...OPTIONS, projectId: "p-a", provider: "Claude Code", title: "Fix" } },
  });
  assert.deepEqual(hive.calls[1], { cmd: "send_message", args: { chatId: "c1", text: "Fix\n\napi", attachments: [] } });
});

test("marks a machine that cannot be reached as not started with the reason", async () => {
  const hive = hiveAnswering({ create_chat: refused("The hive is not connected") });
  const group = groupOn("a");
  const progress = await startRun(hive.caller, group, group.runs[0]);
  assert.deepEqual(progress, { phase: "notStarted", chatId: null, problem: "The hive is not connected" });
});

test("keeps the created chat when sending fails and only resends on retry", async () => {
  const failing = hiveAnswering({ create_chat: () => ({ id: "c1" }), send_message: refused("closed") });
  const group = groupOn("a");
  const failed = await startRun(failing.caller, group, group.runs[0]);
  assert.deepEqual(failed, { phase: "notStarted", chatId: "c1", problem: "closed" });

  const retrying = hiveAnswering({ send_message: () => null });
  const progress = await startRun(retrying.caller, group, { ...group.runs[0], progress: failed });
  assert.deepEqual(progress, { phase: "started", chatId: "c1", section: "running" });
  assert.deepEqual(
    retrying.calls.map((call) => call.cmd),
    ["send_message"],
  );
});

test("one machine failing leaves the others alone", () => {
  const group = groupOn("a", "b");
  const updated = withRunProgress(group, "a", { phase: "notStarted", chatId: null, problem: "offline" });
  assert.deepEqual(updated.runs[1].progress, { phase: "starting" });
  assert.equal(describeTally(updated), "1 starting · 1 couldn't start");
});

test("retries only machines that did not start", () => {
  const group = withRunProgress(groupOn("a", "b"), "a", { phase: "notStarted", chatId: null, problem: "offline" });
  const started = withRunProgress(group, "b", { phase: "started", chatId: "c2", section: "running" });
  const retried = withRetryStarting(started, "a");
  assert.deepEqual(retried.runs[0].progress, { phase: "starting" });
  assert.equal(withRetryStarting(retried, "b"), retried);
  assert.equal(withRetryStarting(retried, "missing"), retried);
});

test("follows each chat into needs you, done and failed", () => {
  const group = withRunProgress(groupOn("a", "b"), "a", { phase: "started", chatId: "c1", section: "running" });
  const asking = withChatState(group, "a", "question");
  assert.deepEqual(asking.runs[0].progress, { phase: "started", chatId: "c1", section: "waiting" });
  assert.equal(withChatState(asking, "a", "permission"), asking);
  assert.equal(withChatState(asking, "b", "done"), asking);
  const bothStarted = withRunProgress(asking, "b", { phase: "started", chatId: "c2", section: "running" });
  const done = withChatState(bothStarted, "b", "done");
  const failed = withChatState(done, "a", "failed");
  assert.equal(describeTally(failed), "1 failed · 1 done");
});

test("a run still starting when the app closed comes back as retryable", () => {
  const group = withRunProgress(groupOn("a", "b"), "b", { phase: "started", chatId: "c2", section: "done" });
  const restored = restoredGroup(group);
  assert.deepEqual(restored.runs[0].progress, { phase: "notStarted", chatId: null, problem: INTERRUPTED_PROBLEM });
  assert.deepEqual(restored.runs[1].progress, group.runs[1].progress);
});

test("keeps the newest groups first, replaces in place and caps the list", () => {
  const older = { ...groupOn("a"), id: "old" };
  const newer = { ...groupOn("b"), id: "new" };
  const remembered = withGroupRemembered([older], newer);
  assert.deepEqual(
    remembered.map((group) => group.id),
    ["new", "old"],
  );
  const renamed = { ...older, title: "Changed" };
  assert.deepEqual(
    withGroupRemembered(remembered, renamed).map((group) => group.title),
    ["Fix tests", "Changed"],
  );
  const many = Array.from({ length: RECENT_GROUP_LIMIT + 5 }, (_, index) => ({ ...older, id: `g${index}` }));
  assert.equal(withGroupRemembered(many, newer).length, RECENT_GROUP_LIMIT);
});

test("accepts saved groups and rejects damaged ones", () => {
  const group = withRunProgress(groupOn("a", "b"), "a", { phase: "started", chatId: "c1", section: "waiting" });
  const saved: unknown = JSON.parse(JSON.stringify([group]));
  assert.equal(isFanOutGroupList(saved), true);
  assert.equal(isFanOutGroupList({}), false);
  const badSection = withRunProgress(group, "b", { phase: "started", chatId: "c2", section: "lost" as "done" });
  assert.equal(isFanOutGroupList([badSection]), false);
  const badOptions = { ...group, runs: [{ ...group.runs[0], target: { ...targetOn("a"), options: { model: "x" } } }] };
  assert.equal(isFanOutGroupList([badOptions]), false);
});

test("forgets only the deleted group", () => {
  const first = { ...groupOn("a"), id: "first" };
  const second = { ...groupOn("b"), id: "second" };
  assert.deepEqual(
    withoutGroup([first, second], "first").map((group) => group.id),
    ["second"],
  );
  assert.deepEqual(withoutGroup([first], "missing"), [first]);
});
