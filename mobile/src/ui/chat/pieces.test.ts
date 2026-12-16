import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatOptions } from "../../../../src/api.ts";
import { setupLabel, setupRows, type SetupLists } from "./agentSetup.ts";
import { EndGrowth, type RowPlaces } from "./endGrowth.ts";
import { parseInline } from "./markdown/inline.ts";
import { messagePieces, shownMessage } from "./messageCut.ts";
import { columnWidths, MAX_CELL_WIDTH, spreadOver } from "./tableWidths.ts";
import { userParts, type UserPart } from "./userParts.ts";

const OPTIONS: ChatOptions = {
  command: "claude",
  model: "opus",
  effort: "high",
  permissionMode: "default",
  fastMode: false,
  ultracode: false,
  agent: "claude",
};
const LISTS: SetupLists = {
  models: [
    { value: "opus", label: "opus" },
    { value: "sonnet", label: "sonnet" },
  ],
  efforts: ["low", "high"],
  agents: [],
  isUltracodeAvailable: false,
};

test("a wider cell makes a wider column, up to a limit", () => {
  const table = {
    head: [parseInline("Id"), parseInline("What it does")],
    rows: [[parseInline("1"), parseInline("word ".repeat(80))]],
  };
  const [short, long] = columnWidths(table, 1);
  assert.ok(short < long);
  assert.ok(long <= MAX_CELL_WIDTH + 4);
});

test("column widths follow the system font size", () => {
  const table = { head: [parseInline("Name")], rows: [] };
  assert.equal(columnWidths(table, 2)[0], columnWidths(table, 1)[0] * 2);
});

test("a narrow table fills the space and a wide one keeps its width", () => {
  assert.deepEqual(spreadOver([40, 60], 200), [90, 110]);
  assert.deepEqual(spreadOver([140, 160], 200), [140, 160]);
  assert.deepEqual(spreadOver([], 200), []);
});

test("a message splits into text and fenced code", () => {
  const parts = userParts("Look at this\n```ts\nconst a = 1;\nconst b = 2;\n```\nand fix `a`");
  assert.deepEqual(parts.map((part) => part.kind), ["text", "code", "text"]);
  assert.deepEqual(parts[1], { kind: "code", language: "ts", source: "const a = 1;\nconst b = 2;", lineCount: 2 });
  assert.deepEqual(parts[2], {
    kind: "text",
    nodes: [
      { kind: "text", text: "and fix " },
      { kind: "code", text: "a" },
    ],
  });
});

test("a message with two fences keeps both apart", () => {
  const parts = userParts("```\none\n```\nthen\n```\ntwo\n```");
  assert.deepEqual(parts.map((part) => (part.kind === "code" ? part.source : "text")), ["one", "text", "two"]);
});

test("markdown signs and an unfinished fence in a message stay as typed", () => {
  const parts = userParts("# not a title\n```ts\nstill open");
  assert.equal(parts.length, 1);
  assert.equal(parts[0].kind, "text");
});

function textIn(parts: readonly UserPart[]): string {
  return parts.map((part) => (part.kind === "code" ? part.source : part.nodes.map((node) => node.text).join(""))).join("\n");
}

function numbered(count: number): string {
  return Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n");
}

test("a message of a normal size is shown as it is", () => {
  const parts = userParts(numbered(16));
  assert.deepEqual(shownMessage(parts), { parts, isCut: false });
  assert.equal(shownMessage(userParts("word ".repeat(100))).isCut, false);
});

test("a long message shows its first lines", () => {
  const { parts, isCut } = shownMessage(userParts(numbered(17)));
  assert.equal(isCut, true);
  assert.equal(textIn(parts), `${numbered(12)}…`);
});

test("a long paragraph is cut after a whole word", () => {
  const { parts, isCut } = shownMessage(userParts("wonder ".repeat(4000)));
  assert.equal(isCut, true);
  assert.match(textIn(parts), /^(wonder )+wonder…$/);
  assert.ok(textIn(parts).length <= 12 * 32 + 1);
});

test("a long text without spaces is cut without splitting an emoji", () => {
  const { parts } = shownMessage(userParts(`a${"😀".repeat(2000)}`));
  assert.match(textIn(parts), /^a(😀)+…$/u);
});

test("a cut inside inline code keeps its looks", () => {
  const { parts } = shownMessage(userParts(`Run \`${"npm test ".repeat(200)}\` now`));
  assert.equal(parts.length, 1);
  assert.deepEqual(parts[0].kind === "text" && parts[0].nodes.map((node) => node.kind), ["text", "code", "text"]);
  assert.ok(!textIn(parts).includes("`"));
});

test("a code block in a long message is shown as a block or left out, never opened halfway", () => {
  const code = `\`\`\`ts\n${numbered(40)}\n\`\`\``;
  const short = shownMessage(userParts(`Why?\n${code}\nPlease fix`));
  assert.equal(short.isCut, false);
  const early = shownMessage(userParts(`Why?\n${code}\n${numbered(30)}`));
  assert.deepEqual(early.parts.map((part) => part.kind), ["text", "code", "text"]);
  assert.equal(early.isCut, true);
  const late = shownMessage(userParts(`${numbered(30)}\n${code}`));
  assert.deepEqual(late.parts.map((part) => part.kind), ["text"]);
  assert.ok(!textIn(late.parts).includes("`"));
});

test("the whole message comes in small pieces that lose nothing", () => {
  const text = `${numbered(100)}\n\n${"wonder ".repeat(2000)}end\n\`\`\`\n${numbered(5)}\n\`\`\`\n${"x".repeat(5000)}`;
  const pieces = messagePieces(userParts(text));
  const bare = (value: string) => value.replace(/[\s`]/g, "");
  assert.equal(bare(textIn(pieces)), bare(text));
  assert.ok(pieces.length > 10);
  assert.ok(pieces.every((piece) => textIn([piece]).length <= 30 * 32));
});

test("every agent choice has a row and one picked value", () => {
  const rows = setupRows(OPTIONS, LISTS);
  assert.deepEqual(
    rows.map((row) => row.label),
    ["Account", "Model", "Reasoning", "Speed", "Permissions", "Agent"],
  );
  assert.ok(rows.every((row) => !row.isLocked));
  assert.equal(rows.find((row) => row.label === "Permissions")?.value, "Ask every time");
});

test("while a turn runs only the choices that need no restart stay open", () => {
  const rows = setupRows(OPTIONS, LISTS, (change) => "command" in change);
  const locked = rows.filter((row) => row.isLocked).map((row) => row.label);
  assert.ok(locked.includes("Account"));
  assert.ok(!locked.includes("Permissions"));
});

test("the chip names the model and how hard it thinks", () => {
  assert.equal(setupLabel(OPTIONS, LISTS), "Opus · High");
});

function placesOf(tops: Readonly<Record<string, number>>, firstVisible: string): RowPlaces {
  return { firstVisibleKey: () => firstVisible, topOf: (key) => tops[key] ?? null };
}

test("a message added below what is on screen counts as growth at the end", () => {
  const growth = new EndGrowth();
  growth.resizedTo(1000, placesOf({ a: 400 }, "a"));
  assert.equal(growth.resizedTo(1120, placesOf({ a: 400, b: 1000 }, "a")), 120);
});

test("rows above the screen changing height are not growth at the end", () => {
  const growth = new EndGrowth();
  growth.resizedTo(1000, placesOf({ a: 400 }, "a"));
  assert.equal(growth.resizedTo(760, placesOf({ a: 160 }, "a")), 0);
  assert.equal(growth.resizedTo(900, placesOf({ a: 200 }, "a")), 100);
});

test("when the row on screen is gone the whole change counts", () => {
  const growth = new EndGrowth();
  growth.resizedTo(1000, placesOf({ a: 400 }, "a"));
  assert.equal(growth.resizedTo(1050, placesOf({ b: 300 }, "b")), 50);
});
