import assert from "node:assert/strict";
import { test } from "node:test";
import { byteSizeLabel, childPath, isSecretRefusal, nameOf, numberedLines } from "./projectFiles.ts";

test("joins folder paths relative to the project root", () => {
  assert.equal(childPath("", "src"), "src");
  assert.equal(childPath("src/ui", "a.ts"), "src/ui/a.ts");
  assert.equal(nameOf("src/ui/a.ts"), "a.ts");
});

test("labels sizes in readable units", () => {
  assert.equal(byteSizeLabel(512), "512 B");
  assert.equal(byteSizeLabel(1536), "1.5 KB");
  assert.equal(byteSizeLabel(20 * 1024 * 1024), "20 MB");
});

test("recognizes the hive refusing a secret file", () => {
  assert.equal(isSecretRefusal("invalid input: secret-file: this file may hold secrets"), true);
  assert.equal(isSecretRefusal("io error: not found"), false);
  assert.equal(isSecretRefusal(null), false);
});

test("numbers file lines without a phantom last line", () => {
  assert.deepEqual(numberedLines("a\nb\n"), [{ number: 1, text: "a" }, { number: 2, text: "b" }]);
});
