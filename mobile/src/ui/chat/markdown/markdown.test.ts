import assert from "node:assert/strict";
import { test } from "node:test";
import { paintCode } from "./codePaint.ts";
import { parseInline, plainText, safeUrl } from "./inline.ts";
import type { Leaf } from "./leaves.ts";
import { LiveMarkdown, markdownLeaves } from "./liveMarkdown.ts";

function kinds(source: string): string[] {
  return markdownLeaves(source).map((leaf) => leaf.content.kind);
}

function textOf(leaf: Leaf): string {
  const { content } = leaf;
  if (content.kind === "paragraph" || content.kind === "heading") return plainText(content.content);
  return content.kind === "code" ? content.source : "";
}

function live(source: string): readonly Leaf[] {
  return new LiveMarkdown().leavesFor(source, false);
}

test("reads bold, italic, strikethrough and code inside a line", () => {
  assert.deepEqual(parseInline("**bold** and *soft* ~~old~~ `a * b`"), [
    { kind: "strong", children: [{ kind: "text", text: "bold" }] },
    { kind: "text", text: " and " },
    { kind: "em", children: [{ kind: "text", text: "soft" }] },
    { kind: "text", text: " " },
    { kind: "del", children: [{ kind: "text", text: "old" }] },
    { kind: "text", text: " " },
    { kind: "code", text: "a * b" },
  ]);
});

test("leaves names with underscores and lone stars alone", () => {
  assert.deepEqual(parseInline("set my_long_name to 2 * 3"), [{ kind: "text", text: "set my_long_name to 2 * 3" }]);
});

test("keeps bold that holds italic", () => {
  assert.equal(plainText(parseInline("***both*** **a *b* c**")), "both a b c");
});

test("joins wrapped lines and keeps a forced break", () => {
  assert.deepEqual(parseInline("one\ntwo  \nthree"), [{ kind: "text", text: "one two\nthree" }]);
});

test("opens only web and mail links", () => {
  assert.equal(safeUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(safeUrl("mailto:a@example.com"), "mailto:a@example.com");
  assert.equal(safeUrl("java\nscript:alert(1)"), null);
  assert.equal(safeUrl("file:///etc/passwd"), null);
  assert.deepEqual(parseInline("[run](javascript:alert)"), [{ kind: "text", text: "run" }]);
  assert.deepEqual(parseInline("[run](intent://scan)"), [{ kind: "text", text: "run" }]);
});

test("links a bare address without the full stop after it", () => {
  assert.deepEqual(parseInline("See https://example.com/a_(b)."), [
    { kind: "text", text: "See " },
    {
      kind: "link",
      url: "https://example.com/a_(b)",
      children: [{ kind: "text", text: "https://example.com/a_(b)" }],
    },
    { kind: "text", text: "." },
  ]);
});

test("reads an image path with spaces, brackets or escapes", () => {
  const image = (src: string) => [{ kind: "image", src, alt: "a" }];
  assert.deepEqual(parseInline("![a](</x/b c.png>)"), image("/x/b c.png"));
  assert.deepEqual(parseInline('![a](</x/b (1.png> "title")'), image("/x/b (1.png"));
  assert.deepEqual(parseInline("![a](/x/b(1).png)"), image("/x/b(1).png"));
  assert.deepEqual(parseInline(String.raw`![a](/x/b\_c\(1.png)`), image("/x/b_c(1.png"));
  assert.deepEqual(parseInline("![a](https://example.com/a.png)"), image("https://example.com/a.png"));
  assert.equal(plainText(parseInline("![a](/x/b c.png)")), "![a](/x/b c.png)");
});

test("reads an image caption with nested or escaped brackets", () => {
  const image = (alt: string, src = "/x/b.png") => ({ kind: "image", src, alt });
  assert.deepEqual(parseInline("![a [1]](/x/b.png)"), [image("a [1]")]);
  assert.deepEqual(parseInline("![a [b [c]] d](/x/b.png)"), [image("a [b [c]] d")]);
  assert.deepEqual(parseInline(String.raw`![a \] b](/x/b.png)`), [image("a ] b")]);
  assert.deepEqual(parseInline(String.raw`![a \[ b](/x/b.png)`), [image("a [ b")]);
  assert.deepEqual(parseInline("![](/x/b.png)"), [image("")]);
  assert.deepEqual(parseInline(String.raw`![a [1]](/x/1.png) ![b](/x/2.png)![c \]](/x/3.png)`), [
    image("a [1]", "/x/1.png"),
    { kind: "text", text: " " },
    image("b", "/x/2.png"),
    image("c ]", "/x/3.png"),
  ]);
});

test("keeps the text of brackets that hold no image", () => {
  assert.equal(plainText(parseInline("wow! [a] ![b] (c)")), "wow! [a] ![b] (c)");
  assert.equal(plainText(parseInline("Hi! see [1](https://example.com/a)")), "Hi! see 1");
  assert.equal(plainText(parseInline("![a [b(/x/b.png)")), "![a [b(/x/b.png)");
});

function shown(source: string): string[] {
  return markdownLeaves(source).map((leaf) =>
    leaf.content.kind === "media" ? `${leaf.content.mediaKind} ${leaf.content.path}` : textOf(leaf),
  );
}

test("shows a file on this machine as media, alone or right under a line of text", () => {
  assert.deepEqual(shown("Here:\n\n![a](</x/b c.png>)\n\nDone"), ["Here:", "image /x/b c.png", "Done"]);
  assert.deepEqual(shown("Here it is:\n![a](/x/b.png)\nTell me"), ["Here it is:", "image /x/b.png", "Tell me"]);
  assert.deepEqual(shown("![a](/x/1.png)\n![b](/x/2.MP4)"), ["image /x/1.png", "video /x/2.MP4"]);
  assert.deepEqual(shown("![a [1]](/x/1.png) ![b](/x/2.png)"), ["image /x/1.png", "image /x/2.png"]);
  assert.deepEqual(shown("**See ![a](/x/b.html) now**"), ["See", "html /x/b.html", "now"]);
  assert.deepEqual(shown("- one ![a](/x/b.png)\n- two"), ["one", "image /x/b.png", "two"]);
  assert.deepEqual(shown("| a |\n|---|\n| ![b](/x/b.png) |").slice(1), ["image /x/b.png"]);
});

test("leaves web images and other files as they were", () => {
  assert.deepEqual(kinds("![a](https://example.com/a.png)"), ["image"]);
  assert.deepEqual(kinds("![a](/x/notes.txt)"), ["image"]);
  assert.deepEqual(kinds("See ![a](https://example.com/a.png)"), ["paragraph"]);
});

test("holds media back until the reply is written", () => {
  const document = new LiveMarkdown();
  const source = "![a](/x/b.png)\n\nOne\n\nTwo\n\nThree";
  const isWritten = (leaves: readonly Leaf[]) => leaves[0].content.kind === "media" && leaves[0].content.isWritten;
  assert.equal(isWritten(document.leavesFor(source, false)), false);
  assert.equal(isWritten(document.leavesFor(source, true)), true);
  assert.deepEqual(document.leavesFor(source, true), markdownLeaves(source));
});

test("splits a reply into one leaf per readable piece", () => {
  const source = "# Title\n\nHello\n\n- one\n- two\n\n```ts\nconst a = 1\n```\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  assert.deepEqual(kinds(source), ["heading", "paragraph", "paragraph", "paragraph", "code", "rule", "table"]);
});

test("nests lists with a marker for every level", () => {
  const leaves = markdownLeaves("- one\n  - two\n    - three\n\n7. seven\n8. eight");
  assert.deepEqual(
    leaves.map((leaf) => leaf.markers.map((marker) => (marker.kind === "bullet" ? marker.shape : marker.kind))),
    [["dot"], ["ring"], ["square"], ["number"], ["number"]],
  );
  assert.deepEqual(leaves.map((leaf) => leaf.inset), [24, 48, 72, 28, 28]);
});

test("reads task lists and quiets what is done", () => {
  const leaves = markdownLeaves("- [x] shipped\n- [ ] next");
  assert.deepEqual(leaves.map((leaf) => [textOf(leaf), leaf.isSoft]), [
    ["shipped", true],
    ["next", false],
  ]);
});

test("draws one bar through every piece of a quote", () => {
  const leaves = markdownLeaves("> first\n>\n> second");
  assert.deepEqual(
    leaves.map((leaf) => leaf.bars),
    [[{ left: 0, isStart: true, isEnd: false }], [{ left: 0, isStart: false, isEnd: true }]],
  );
});

test("keeps escaped pipes inside a table cell", () => {
  const [leaf] = markdownLeaves("| a | b |\n|:--|--:|\n| x \\| y | `p|q` |");
  assert.ok(leaf.content.kind === "table");
  assert.deepEqual(leaf.content.rows[0].map(plainText), ["x | y", "p|q"]);
  assert.deepEqual(leaf.content.aligns, ["left", "right"]);
});

test("shows half written markdown without stray marks", () => {
  assert.equal(textOf(live("This is **very impor")[0]), "This is very impor");
  assert.equal(textOf(live("Read [the docs](https://exa")[0]), "Read the docs");
  assert.equal(textOf(live("Run `npm te")[0]), "Run npm te");
  assert.equal(textOf(live("Done **")[0]), "Done");
  assert.deepEqual(live("Text\n\n## ").map(textOf), ["Text"]);
  assert.deepEqual(live("Text\n\n| a | b").map(textOf), ["Text"]);
});

test("shows code as code before its fence is closed", () => {
  const leaves = live("Look:\n\n```ts\nconst a = 1\n``");
  assert.deepEqual(leaves.map((leaf) => leaf.content.kind), ["paragraph", "code"]);
  assert.equal(textOf(leaves[1]), "const a = 1");
});

const LONG_REPLY = [
  "# Plan",
  "First paragraph with **bold** text.",
  "- one\n- two\n  - deeper\n- three",
  "```ts\nconst a = 1;\n\nconst b = 2;\n```",
  "> quoted **words**\n> go on",
  "| name | size |\n|---|---|\n| a | 1 |\n| b | 2 |",
  "1. first\n\n2. second",
  "Last words.",
].join("\n\n");

test("ends with the same leaves however the text arrives", () => {
  for (const size of [1, 3, 7, 40]) {
    const document = new LiveMarkdown();
    for (let end = size; end < LONG_REPLY.length; end += size) document.leavesFor(LONG_REPLY.slice(0, end), false);
    assert.deepEqual(document.leavesFor(LONG_REPLY, true), markdownLeaves(LONG_REPLY));
  }
});

test("keeps finished pieces as the same objects while text streams in", () => {
  const document = new LiveMarkdown();
  const before = document.leavesFor("One.\n\nTwo.\n\nThree.\n\nFour", false);
  const after = document.leavesFor("One.\n\nTwo.\n\nThree.\n\nFour and more", false);
  assert.ok(before[0] === after[0] && before[1] === after[1] && before[2] === after[2]);
  assert.notEqual(before[3], after[3]);
});

test("starts over when the text is replaced", () => {
  const document = new LiveMarkdown();
  document.leavesFor("One.\n\nTwo.\n\nThree.\n\nFour", false);
  assert.deepEqual(document.leavesFor("Other text", true).map(textOf), ["Other text"]);
});

test("reads a very long line of marks quickly", () => {
  const startedAt = performance.now();
  markdownLeaves("*a _b ".repeat(2000));
  markdownLeaves(`${"![a [b ".repeat(2000)}${"]".repeat(2000)}`);
  assert.ok(performance.now() - startedAt < 2000);
});

test("quiets code with a few tones and loses no character", () => {
  const source = 'const a = "x"; // note\nreturn 42;';
  const tokens = paintCode(source, "ts");
  assert.equal(tokens.map((token) => token.text).join(""), source);
  assert.deepEqual(
    tokens.filter((token) => token.tone !== "plain").map((token) => token.tone),
    ["keyword", "string", "comment", "keyword", "number"],
  );
});
