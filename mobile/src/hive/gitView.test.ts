import assert from "node:assert/strict";
import { test } from "node:test";
import type { GitStatus } from "@desktop/types";
import {
  canOpenPullRequest,
  canPush,
  changeLetterOf,
  ghProblemMessage,
  hunksFromDiff,
  syncLabelOf,
} from "./gitView.ts";

function status(change: Partial<GitStatus>): GitStatus {
  const base: GitStatus = {
    branch: "main",
    head: "abc",
    upstream: "origin/main",
    ahead: 0,
    behind: 0,
    aheadOfDefault: 0,
    hasRemote: true,
    files: [],
  };
  return { ...base, ...change };
}

test("describes how the branch stands against its remote", () => {
  assert.equal(syncLabelOf(status({})), "Up to date");
  assert.equal(syncLabelOf(status({ ahead: 1, behind: 2 })), "1 commit to push, 2 to pull");
  assert.equal(syncLabelOf(status({ upstream: null })), "Not pushed yet");
  assert.equal(syncLabelOf(status({ hasRemote: false })), "No remote");
});

test("allows pushing only new work on a named branch with a remote", () => {
  assert.equal(canPush(status({})), false);
  assert.equal(canPush(status({ ahead: 3 })), true);
  assert.equal(canPush(status({ upstream: null })), true);
  assert.equal(canPush(status({ branch: null, upstream: null })), false);
  assert.equal(canOpenPullRequest(status({ hasRemote: false })), false);
});

test("turns a unified diff into hunks of signed lines", () => {
  const diff = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n";
  assert.deepEqual(hunksFromDiff(diff), [
    [
      { kind: "context", text: "one" },
      { kind: "deletion", text: "two" },
      { kind: "addition", text: "TWO" },
    ],
  ]);
  assert.deepEqual(hunksFromDiff(""), []);
});

test("explains a missing or signed-out GitHub CLI", () => {
  assert.match(ghProblemMessage("gh-not-installed: install the GitHub CLI") ?? "", /not installed/);
  assert.match(ghProblemMessage("gh-not-logged-in: run `gh auth login`") ?? "", /gh auth login/);
  assert.equal(ghProblemMessage("git: rejected"), null);
  assert.equal(changeLetterOf("untracked"), "U");
});
