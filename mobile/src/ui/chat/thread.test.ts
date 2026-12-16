import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem, Step } from "@desktop/types";
import type { ChatAgent } from "@/hive/chatAgents";
import { crewEnded, crewOf, crewSummary, doingNow, waitingLabel } from "./crew.ts";
import { deliveryOf, type Outgoing } from "./outbox.ts";
import { rowIndexOf, ThreadRows, type ThreadInput } from "./threadRows.ts";
import { turnReplies } from "./turnReplies.ts";
import { workingLabel } from "./workingLabel.ts";
import { elapsedWords, foldLabel, presentTool } from "./words.ts";

function user(id: string, text = id): FeedItem {
  return { id, kind: "user", text, time: "" };
}

function turnEnd(id: string): FeedItem {
  return { id, kind: "turnEnd" };
}

function writtenAt(item: FeedItem, happenedAt: number): FeedItem {
  return { ...item, happenedAt } as FeedItem;
}

function reply(id: string, markdown: string, isFinal = true): FeedItem {
  return { id, kind: "agent", messageId: id, blockIndex: 0, markdown, isFinal, time: "" };
}

function step(id: string, change: Partial<Step> = {}): Step {
  return { id, verb: "Ran", detail: `do ${id}`, description: "", isNested: false, isFailed: false, ...change };
}

function steps(id: string, ...taken: Step[]): FeedItem {
  return { id, kind: "steps", steps: taken, files: 0, time: "" };
}

function subagent(id: string, status: "running" | "completed" | "failed" = "running"): FeedItem {
  return {
    id,
    kind: "subagent",
    toolUseId: id,
    agentType: "Explore",
    description: id,
    status,
    lastTool: null,
    summary: null,
    steps: [],
  };
}

function agent(id: string, change: Partial<ChatAgent> = {}): ChatAgent {
  return {
    id,
    title: id,
    agentType: "Explore",
    status: "running",
    needsApproval: false,
    startedAt: null,
    lastActivityAt: null,
    lastTool: null,
    summary: null,
    steps: [],
    ...change,
  };
}

function input(items: FeedItem[], change: Partial<ThreadInput> = {}): ThreadInput {
  const nothing = { waiting: [], rowKeys: new Map(), openFolds: new Set<string>(), agentStatuses: new Map() };
  return { items, ...nothing, isTurnActive: true, hasOlder: false, ...change };
}

function outgoing(text: string, knownIds: string[], isFailed = false): Outgoing {
  return { id: `out-${text}`, text, images: [], isFailed, knownIds: new Set(knownIds) };
}

test("keeps every settled row as the same object while a reply streams in", () => {
  const thread = new ThreadRows();
  const settled = [user("u"), reply("a", "One.\n\nTwo."), steps("s", step("1"))];
  const before = thread.rowsFor(input([...settled, reply("b", "Three.\n\nFou", false)]));
  const after = thread.rowsFor(input([...settled, reply("b", "Three.\n\nFour", false)]));
  const changed = after.filter((row, index) => row !== before[index]);
  assert.deepEqual(changed.map((row) => row.key), ["b:1"]);
});

test("opens a fold into its steps and keeps the fold row in place", () => {
  const thread = new ThreadRows();
  const items = [user("u"), steps("s", step("1"), step("2"))];
  const closed = thread.rowsFor(input(items));
  const open = thread.rowsFor(input(items, { openFolds: new Set(["s"]) }));
  assert.deepEqual(closed.map((row) => row.kind), ["user", "fold"]);
  assert.deepEqual(open.map((row) => row.kind), ["user", "fold", "step", "step"]);
  assert.equal(open[1].key, closed[1].key);
  assert.equal(open[0], closed[0]);
});

test("notes what you allowed and what you declined", () => {
  const rows = new ThreadRows().rowsFor(
    input([steps("s", step("1", { decision: "once" }), step("2", { decision: "deny" }))]),
  );
  assert.deepEqual(
    rows.map((row) => (row.kind === "note" ? [row.text, row.detail] : row.kind)),
    ["fold", ["Allowed", "do 1"], ["You declined", "do 2"]],
  );
});

test("leaves requests out of the conversation", () => {
  const question: FeedItem = { id: "q", kind: "question", requestId: "q", questions: [], since: 0 };
  assert.deepEqual(new ThreadRows().rowsFor(input([question])), []);
});

test("says one quiet line once the agents of a turn have ended", () => {
  const busy = [user("u"), subagent("a", "completed"), subagent("b")];
  const kinds = (items: FeedItem[], isTurnActive = true) =>
    new ThreadRows().rowsFor(input(items, { isTurnActive })).map((row) => (row.kind === "crew" ? row.text : row.kind));
  assert.deepEqual(kinds(busy), ["user"]);
  assert.deepEqual(kinds([user("u"), subagent("a", "completed"), subagent("b", "failed")]), [
    "user",
    "1 agent finished, 1 failed",
  ]);
  assert.deepEqual(kinds(busy, false), ["user", "1 agent finished, 1 stopped"]);
});

test("words the line of a crew by what the agents list knows, without moving anything", () => {
  const thread = new ThreadRows();
  const items = [user("u"), subagent("a"), subagent("b"), reply("r", "Done")];
  const before = thread.rowsFor(input(items, { isTurnActive: false }));
  const unknown = thread.rowsFor(input(items, { isTurnActive: false, agentStatuses: new Map([["z", "completed"]]) }));
  assert.equal(unknown, before);
  const agentStatuses = new Map([["a", "completed"], ["b", "failed"]] as const);
  const after = thread.rowsFor(input(items, { isTurnActive: false, agentStatuses }));
  assert.deepEqual(after.filter((row, index) => row !== before[index]).map((row) => row.kind), ["crew"]);
  assert.deepEqual(after.map(({ key, gap }) => [key, gap]), before.map(({ key, gap }) => [key, gap]));
  assert.deepEqual([before, after].map((rows) => rows.flatMap((row) => (row.kind === "crew" ? [row.text] : []))), [
    ["2 agents stopped"],
    ["1 agent finished, 1 failed"],
  ]);
  const busy = thread.rowsFor(input([user("u"), subagent("a")], { agentStatuses }));
  assert.deepEqual(busy.map((row) => row.kind), ["user"]);
});

test("keeps the row of a sent message when the machine confirms it", () => {
  const waitingFor = [outgoing("go", ["u"])];
  const before = deliveryOf(waitingFor, [user("u", "go")]);
  assert.deepEqual(before.waiting, waitingFor);
  const items = [user("u", "go"), user("new", "go")];
  const after = deliveryOf(waitingFor, items);
  assert.deepEqual(after.waiting, []);
  const rows = new ThreadRows().rowsFor(input(items, after));
  assert.deepEqual(rows.map((row) => row.key), ["u", "out-go"]);
});

test("matches two equal messages one by one", () => {
  const sent = [outgoing("go", []), { ...outgoing("go", []), id: "second" }];
  assert.deepEqual(deliveryOf(sent, [user("a", "go")]).waiting.map((item) => item.id), ["second"]);
});

test("leaves room above the first row only while older messages exist", () => {
  const thread = new ThreadRows();
  const items = [user("u"), reply("a", "One.")];
  const gapsWith = (hasOlder: boolean) => thread.rowsFor(input(items, { hasOlder })).map((row) => row.gap);
  assert.deepEqual(gapsWith(true), [24, 24]);
  assert.deepEqual(gapsWith(false), [0, 24]);
});

test("finds a row for a message, or the one just before when it has none", () => {
  const hidden: FeedItem = { id: "hidden", kind: "question", requestId: "q", questions: [], since: 0 };
  const items = [user("u"), reply("a", "One.\n\nTwo."), hidden, user("last")];
  const rows = new ThreadRows().rowsFor(input(items));
  assert.equal(rowIndexOf(rows, items, "a"), 1);
  assert.equal(rowIndexOf(rows, items, "hidden"), 3);
  assert.equal(rowIndexOf(rows, items, "gone"), -1);
});

test("collects the whole reply of a turn without its steps", () => {
  const items = [
    user("1"),
    reply("a", "# One"),
    steps("s", step("1")),
    reply("blank", " "),
    reply("b", "- two\n- three"),
    user("2"),
    steps("t", step("2")),
    user("3"),
    reply("c", "Last"),
  ];
  const { beforeItem, latest } = turnReplies(items, false);
  assert.deepEqual([...beforeItem], [["2", { itemId: "b", text: "# One\n\n- two\n- three", happenedAt: null }]]);
  assert.deepEqual(latest, { itemId: "c", text: "Last", happenedAt: null });
});

test("offers no copy of a reply that is still being written", () => {
  const writing = [user("1"), reply("a", "One", false)];
  assert.equal(turnReplies(writing, true).latest, null);
  assert.equal(turnReplies([user("1"), reply("a", "One")], true).latest, null);
  assert.equal(turnReplies([...writing, user("2")], true).beforeItem.size, 0);
  assert.deepEqual(turnReplies(writing, false).latest, { itemId: "a", text: "One", happenedAt: null });
});

test("dates a reply by its last written part", () => {
  const items = [
    user("1"),
    writtenAt(reply("a", "One"), 100),
    writtenAt(reply("b", "Two"), 200),
    writtenAt(reply("blank", " "), 300),
  ];
  assert.deepEqual(turnReplies(items, false).latest, { itemId: "b", text: "One\n\nTwo", happenedAt: 200 });
});

test("keeps the reply before an automatic turn apart from the one after it", () => {
  const items = [user("1"), writtenAt(reply("a", "One"), 100), turnEnd("e"), writtenAt(reply("b", "Two"), 200), turnEnd("f")];
  const { beforeItem, latest } = turnReplies(items, false);
  assert.deepEqual([...beforeItem], [["b", { itemId: "a", text: "One", happenedAt: 100 }]]);
  assert.deepEqual(latest, { itemId: "b", text: "Two", happenedAt: 200 });
  assert.deepEqual([...turnReplies(items.slice(0, 4), true).beforeItem.keys()], ["b"]);
  assert.equal(turnReplies(items.slice(0, 3), true).latest, null);
});

test("draws the end of a turn as nothing but the copy row of its reply", () => {
  const rowsOf = (...items: FeedItem[]) =>
    new ThreadRows().rowsFor(input(items, { isTurnActive: false })).map(({ key, gap }) => ({ key, gap }));
  const first = [user("1"), reply("a", "One")];
  assert.deepEqual(rowsOf(...first, turnEnd("e")), rowsOf(...first));
  assert.deepEqual(rowsOf(...first, turnEnd("e"), user("2")), rowsOf(...first, user("2")));
  assert.deepEqual(rowsOf(...first, turnEnd("e"), reply("b", "Two")).map(({ key }) => key), ["1", "a:0", "a:copy", "b:0"]);
});

test("keeps a copy row as the same object until its text or its time changes", () => {
  const thread = new ThreadRows();
  const copyRow = (happenedAt?: number) => {
    const answer = happenedAt === undefined ? reply("a", "One") : writtenAt(reply("a", "One"), happenedAt);
    return thread.rowsFor(input([user("1"), answer, user("2")])).find((row) => row.kind === "copy");
  };
  const undated = copyRow();
  assert.equal(copyRow(), undated);
  const dated = copyRow(100);
  assert.deepEqual(dated, { ...undated, happenedAt: 100 });
  assert.equal(copyRow(100), dated);
});

test("puts one copy row at the end of every turn but the last", () => {
  const items = [user("1"), reply("a", "One"), steps("s", step("1")), reply("b", "Two"), user("2"), reply("c", "Three")];
  const thread = new ThreadRows();
  const kindsOf = (change: Partial<ThreadInput>) => thread.rowsFor(input(items, change)).map((row) => row.kind);
  const settled = ["user", "leaf", "fold", "leaf", "copy", "user", "leaf"];
  assert.deepEqual(kindsOf({}), settled);
  assert.deepEqual(kindsOf({ isTurnActive: false }), settled);
  assert.deepEqual(kindsOf({ isTurnActive: false, waiting: [outgoing("go", [])] }), [...settled, "copy", "user"]);
});

test("sorts the crew by who needs you first and drops earlier turns", () => {
  const items = [user("1"), subagent("old", "completed"), user("2"), subagent("a", "completed"), subagent("b"), subagent("c")];
  const agents = [
    agent("old", { status: "completed" }),
    agent("a", { status: "completed" }),
    agent("b"),
    agent("c", { needsApproval: true }),
  ];
  const crew = crewOf(agents, items, true);
  assert.deepEqual(crew.map(({ agent: { id }, state }) => [id, state]), [
    ["c", "approval"],
    ["b", "running"],
    ["a", "finished"],
  ]);
  assert.equal(waitingLabel(crew), "Waiting for 2 agents");
  assert.deepEqual(crewSummary(crew).map((part) => part.text), ["1 agent working", "1 waiting", "1 done"]);
  assert.equal(waitingLabel(crewOf(agents, items, false)), null);
});

test("says what an agent is doing in plain words", () => {
  const steps = [step("1", { verb: "Searched", detail: "status=failed" })];
  assert.equal(doingNow({ agent: agent("a", { steps }), state: "running" }), "Searching for status=failed");
  assert.equal(doingNow({ agent: agent("a", { lastTool: "Ran npm test" }), state: "running" }), "Running npm test");
  assert.equal(presentTool("Searched the web for expo"), "Searching the web for expo");
  assert.equal(crewEnded([{ state: "stopped" }]), "1 agent stopped");
});

test("names the current work on the working line", () => {
  const feed = (items: FeedItem[], ...running: string[]) => ({
    items,
    runningTools: Object.fromEntries(running.map((id) => [id, id])),
  });
  assert.equal(workingLabel(feed([reply("a", "Hi", false)]), null), "Writing");
  assert.equal(workingLabel(feed([steps("s", step("1"))], "1"), null), "Running do 1");
  assert.equal(workingLabel(feed([steps("s", step("1", { description: "Run the tests" }))], "1"), null), "Run the tests");
  assert.equal(workingLabel(feed([steps("s", step("1"))]), "Waiting for 1 agent"), "Waiting for 1 agent");
  assert.equal(workingLabel(feed([]), null), "Thinking");
});

test("writes counts and times the short way", () => {
  assert.equal(foldLabel(6, 2, 0), "6 steps, 2 files");
  assert.equal(foldLabel(1, 0, 1), "1 step, 1 failed");
  assert.equal(elapsedWords(58_400), "58s");
  assert.equal(elapsedWords(671_000), "11m 11s");
  assert.equal(elapsedWords(3_900_000), "1h 05m");
});
