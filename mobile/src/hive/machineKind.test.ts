import assert from "node:assert/strict";
import { test } from "node:test";
import { machineKindOf } from "./machineKind.ts";

test("a machine's picture follows its name, then its system", () => {
  assert.equal(machineKindOf("my-macbook", "macOS"), "laptop");
  assert.equal(machineKindOf("mbp-travel", undefined), "laptop");
  assert.equal(machineKindOf("build-box", "linux"), "server");
  assert.equal(machineKindOf("studio", "macOS"), "desktop");
  assert.equal(machineKindOf("studio", undefined), "desktop");
});
