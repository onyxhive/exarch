import assert from "node:assert/strict";
import { test } from "node:test";
import { openFence, streamingMarkdown, TYPING_CARET } from "./streamingMarkdown.ts";

test("ends plain streaming text with the typing caret", () => {
  assert.equal(streamingMarkdown("Hello **wor"), `Hello **wor${TYPING_CARET}`);
});

test("closes a code fence left open mid-stream so the block keeps its look", () => {
  const partial = "Run this:\n```sh\nnpm te";
  assert.equal(openFence(partial), "```");
  assert.equal(streamingMarkdown(partial), `${partial}${TYPING_CARET}\n\`\`\``);
});

test("leaves finished fences alone and matches the opening marker", () => {
  assert.equal(openFence("```ts\nconst a = 1;\n```\nDone"), null);
  assert.equal(openFence("~~~~\n```\nstill inside"), "~~~~");
  assert.equal(openFence("````\ncode\n```"), "````");
  assert.equal(openFence("```js\n```js"), "```");
});
