import type { AgentEvent, ToolSummary } from "./agentEvents";
import { isAutomaticText, startsAutomaticTurn } from "./automaticText.ts";
import { itemIdFor, newItemId } from "./feedItemIds.ts";
import type { LineEvent } from "./loadedHistory";
import { clockTime } from "./tasks.ts";
import type { FeedItem, ImageAttachment, PermissionDecision, RunningShell, Step } from "./types";

export interface ChatFeed {
  items: FeedItem[];
  runningTools: Record<string, string>;
  shells: Record<string, RunningShell>;
  turnStartedAt: number | null;
  decisions: Record<string, PermissionDecision>;
}

export const EMPTY_FEED: ChatFeed = {
  items: [],
  runningTools: {},
  shells: {},
  turnStartedAt: null,
  decisions: {},
};

const PRESENT_TENSE: Record<string, string> = {
  Ran: "run",
  Read: "read",
  Edited: "edit",
  Wrote: "write",
  Searched: "search",
  Listed: "list",
  Fetched: "fetch",
  "Searched the web for": "search the web for",
  Started: "start",
  Updated: "update",
};

const SHELL_VERB = "Ran";
const FILE_CHANGE_VERBS = new Set(["Edited", "Wrote"]);
const MAIN_AGENT_REQUESTER = "main agent";
const GROUP_PASSTHROUGH_KINDS = new Set<FeedItem["kind"]>(["permission", "subagent"]);

type AgentItem = Extract<FeedItem, { kind: "agent" }>;
type StepsItem = Extract<FeedItem, { kind: "steps" }>;
type SubagentItem = Extract<FeedItem, { kind: "subagent" }>;
type UserItem = Extract<FeedItem, { kind: "user" }>;
type TextDeltaEvent = Extract<LineEvent, { kind: "textDelta" }>;
type TextEvent = Extract<LineEvent, { kind: "text" }>;
type UserTextEvent = Extract<LineEvent, { kind: "userText" }>;
type ToolStartedEvent = Extract<LineEvent, { kind: "toolStarted" }>;

function idOf(feed: ChatFeed, event: LineEvent): string {
  return itemIdFor(feed.items, event.lineId);
}

function isAgentItem(item: FeedItem): item is AgentItem {
  return item.kind === "agent";
}

function withItems(feed: ChatFeed, items: FeedItem[]): ChatFeed {
  return { ...feed, items };
}

function withTurnEnd(feed: ChatFeed, event: LineEvent): ChatFeed {
  return withItems(feed, [...feed.items, { id: idOf(feed, event), kind: "turnEnd" }]);
}

function appendDelta(feed: ChatFeed, event: TextDeltaEvent): ChatFeed {
  const { messageId, index, text, happenedAt } = event;
  const position = feed.items.findLastIndex(
    (item) => isAgentItem(item) && item.messageId === messageId && item.blockIndex === index && !item.isFinal,
  );
  if (position === -1) {
    const created: AgentItem = {
      id: newItemId(),
      kind: "agent",
      messageId,
      blockIndex: index,
      markdown: text,
      isFinal: false,
      time: "",
      happenedAt,
    };
    return withItems(feed, [...feed.items, created]);
  }
  const items = feed.items.map((item, at) =>
    at === position && isAgentItem(item) ? { ...item, markdown: item.markdown + text, happenedAt } : item,
  );
  return withItems(feed, items);
}

function finalizeText(feed: ChatFeed, event: TextEvent): ChatFeed {
  const { messageId, text, happenedAt } = event;
  const position = feed.items.findIndex((item) => isAgentItem(item) && item.messageId === messageId && !item.isFinal);
  if (position === -1) {
    const created: AgentItem = {
      id: idOf(feed, event),
      kind: "agent",
      messageId,
      blockIndex: -1,
      markdown: text,
      isFinal: true,
      time: "",
      happenedAt,
    };
    return withItems(feed, [...feed.items, created]);
  }
  const items = feed.items.map((item, at) =>
    at === position && isAgentItem(item) ? { ...item, markdown: text, isFinal: true, happenedAt } : item,
  );
  return withItems(feed, items);
}

function changedFileCount(steps: Step[]): number {
  return new Set(steps.filter((step) => FILE_CHANGE_VERBS.has(step.verb)).map((step) => step.detail)).size;
}

function openGroupIndex(items: FeedItem[]): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { kind } = items[index];
    if (kind === "steps") return index;
    if (!GROUP_PASSTHROUGH_KINDS.has(kind)) return -1;
  }
  return -1;
}

function groupWith(group: StepsItem, step: Step): StepsItem {
  const steps = [...group.steps, step];
  return { ...group, steps, files: changedFileCount(steps) };
}

function withGroupedStep(items: FeedItem[], step: Step, lineId: string | undefined): FeedItem[] {
  const at = openGroupIndex(items);
  if (at === -1) {
    const id = itemIdFor(items, lineId);
    return [...items, { id, kind: "steps", steps: [step], files: changedFileCount([step]), time: "" }];
  }
  return items.map((item, index) => (index === at && item.kind === "steps" ? groupWith(item, step) : item));
}

function withSubagentStep(items: FeedItem[], parentToolUseId: string, step: Step): FeedItem[] | null {
  const isOwnedBySubagent = items.some((item) => item.kind === "subagent" && item.toolUseId === parentToolUseId);
  if (!isOwnedBySubagent) return null;
  return items.map((item) =>
    item.kind === "subagent" && item.toolUseId === parentToolUseId ? { ...item, steps: [...item.steps, step] } : item,
  );
}

function isSubagentLaunch(items: FeedItem[], toolUseId: string): boolean {
  return items.some((item) => item.kind === "subagent" && item.toolUseId === toolUseId);
}

function withoutStep(items: FeedItem[], stepId: string): FeedItem[] {
  return items.flatMap((item): FeedItem[] => {
    if (item.kind !== "steps") return [item];
    const steps = item.steps.filter((step) => step.id !== stepId);
    if (steps.length === item.steps.length) return [item];
    return steps.length === 0 ? [] : [{ ...item, steps, files: changedFileCount(steps) }];
  });
}

function mapSteps(items: FeedItem[], change: (step: Step) => Step): FeedItem[] {
  return items.map((item) => {
    if (item.kind === "steps") return { ...item, steps: item.steps.map(change) };
    if (item.kind === "subagent") return { ...item, steps: item.steps.map(change) };
    return item;
  });
}

type Shells = Record<string, RunningShell>;

function withShell(shells: Shells, event: ToolStartedEvent): Shells {
  const { toolUseId, parentToolUseId, summary } = event;
  if (summary.verb !== SHELL_VERB || parentToolUseId !== null) return shells;
  const shell: RunningShell = {
    toolUseId,
    command: summary.detail,
    description: summary.description,
    startedAt: Date.now(),
    isBackground: false,
  };
  return { ...shells, [toolUseId]: shell };
}

function withoutShells(shells: Shells, isGone: (shell: RunningShell) => boolean): Shells {
  return Object.fromEntries(Object.entries(shells).filter(([, shell]) => !isGone(shell)));
}

function backgroundShell(feed: ChatFeed, toolUseId: string): ChatFeed {
  const shell = feed.shells[toolUseId];
  if (!shell) return feed;
  return { ...feed, shells: { ...feed.shells, [toolUseId]: { ...shell, isBackground: true } } };
}

function editsOf(summary: ToolSummary): Pick<Step, "filePath" | "edits"> {
  return summary.edits ? { filePath: summary.filePath, edits: summary.edits } : {};
}

function startTool(feed: ChatFeed, event: ToolStartedEvent): ChatFeed {
  const { toolUseId, parentToolUseId, summary } = event;
  const step: Step = {
    id: toolUseId,
    verb: summary.verb,
    detail: summary.detail,
    description: summary.description,
    isNested: parentToolUseId !== null,
    isFailed: false,
    decision: feed.decisions[toolUseId],
    ...editsOf(summary),
  };
  const runningTools = { ...feed.runningTools, [toolUseId]: `${summary.verb} ${summary.detail}` };
  const shells = withShell(feed.shells, event);
  if (isSubagentLaunch(feed.items, toolUseId)) return { ...feed, runningTools, shells };
  const nestedItems = parentToolUseId ? withSubagentStep(feed.items, parentToolUseId, step) : null;
  return { ...feed, runningTools, shells, items: nestedItems ?? withGroupedStep(feed.items, step, event.lineId) };
}

function finishTool(feed: ChatFeed, toolUseId: string, isError: boolean): ChatFeed {
  const runningTools = { ...feed.runningTools };
  delete runningTools[toolUseId];
  const shells = withoutShells(feed.shells, (shell) => shell.toolUseId === toolUseId && !shell.isBackground);
  if (!isError) return { ...feed, runningTools, shells };
  const items = mapSteps(feed.items, (step) => (step.id === toolUseId ? { ...step, isFailed: true } : step));
  return { ...feed, runningTools, shells, items };
}

function requesterOf(feed: ChatFeed, toolUseId: string | null): string {
  const owner = feed.items.find(
    (item) => item.kind === "subagent" && item.steps.some((step) => step.id === toolUseId),
  );
  return owner?.kind === "subagent" ? owner.agentType : MAIN_AGENT_REQUESTER;
}

function permissionItem(event: Extract<AgentEvent, { kind: "permissionRequested" }>, feed: ChatFeed): FeedItem {
  const { summary } = event;
  return {
    id: newItemId(),
    kind: "permission",
    requestId: event.requestId,
    toolUseId: event.toolUseId,
    requester: requesterOf(feed, event.toolUseId),
    action: PRESENT_TENSE[summary.verb] ?? "use",
    target: summary.filePath ?? summary.detail,
    isShell: summary.verb === SHELL_VERB,
    reason: event.reason,
    suggestions: event.suggestions ?? [],
    since: Date.now(),
  };
}

function startSubagent(feed: ChatFeed, event: Extract<LineEvent, { kind: "subagentStarted" }>): ChatFeed {
  if (feed.items.some((item) => item.kind === "subagent" && item.toolUseId === event.toolUseId)) return feed;
  const remaining = withoutStep(feed.items, event.toolUseId);
  const created: SubagentItem = {
    id: itemIdFor(remaining, event.lineId),
    kind: "subagent",
    toolUseId: event.toolUseId,
    agentType: event.agentType,
    description: event.description,
    status: "running",
    lastTool: null,
    summary: null,
    steps: [],
  };
  return withItems(feed, [...remaining, created]);
}

function updateSubagent(feed: ChatFeed, toolUseId: string, change: (item: SubagentItem) => SubagentItem): ChatFeed {
  const items = feed.items.map((item) =>
    item.kind === "subagent" && item.toolUseId === toolUseId ? change(item) : item,
  );
  return withItems(feed, items);
}

function isRequest(item: FeedItem, requestId: string): boolean {
  return (item.kind === "permission" || item.kind === "question") && item.requestId === requestId;
}

function isShowingRequest(feed: ChatFeed, requestId: string): boolean {
  return feed.items.some((item) => isRequest(item, requestId));
}

function withoutRequest(feed: ChatFeed, requestId: string): ChatFeed {
  return withItems(feed, feed.items.filter((item) => !isRequest(item, requestId)));
}

function replaceRequest(feed: ChatFeed, requestId: string, replacement: FeedItem): ChatFeed {
  return withItems(feed, feed.items.map((item) => (isRequest(item, requestId) ? replacement : item)));
}

function endTurn(feed: ChatFeed, event: Extract<LineEvent, { kind: "turnEnded" }>): ChatFeed {
  const shells = withoutShells(feed.shells, (shell) => !shell.isBackground);
  const settled = { ...feed, runningTools: {}, shells, turnStartedAt: null };
  if (!event.isError || !event.message) return withTurnEnd(settled, event);
  const failure: FeedItem = { id: idOf(feed, event), kind: "note", text: `The turn failed: ${event.message}` };
  return withTurnEnd(withItems(settled, [...settled.items, failure]), event);
}

function addUserText(feed: ChatFeed, event: UserTextEvent): ChatFeed {
  const { text, images, happenedAt } = event;
  if (startsAutomaticTurn(text)) return withTurnEnd(feed, event);
  if (isAutomaticText(text)) return feed;
  return withItems(feed, [...feed.items, { id: idOf(feed, event), kind: "user", text, time: "", happenedAt, images }]);
}

export function reduceFeed(feed: ChatFeed, event: LineEvent): ChatFeed {
  switch (event.kind) {
    case "userText":
      return addUserText(feed, event);
    case "textDelta":
      return appendDelta(feed, event);
    case "text":
      return finalizeText(feed, event);
    case "toolStarted":
      return startTool(feed, event);
    case "toolFinished":
      return finishTool(feed, event.toolUseId, event.isError);
    case "permissionRequested":
      if (isShowingRequest(feed, event.requestId)) return feed;
      return withItems(feed, [...feed.items, permissionItem(event, feed)]);
    case "questionAsked":
      if (isShowingRequest(feed, event.requestId)) return feed;
      return withItems(feed, [
        ...feed.items,
        {
          id: newItemId(),
          kind: "question",
          requestId: event.requestId,
          questions: event.questions,
          since: Date.now(),
        },
      ]);
    case "permissionCancelled":
      return withoutRequest(feed, event.requestId);
    case "permissionDecided":
      return withDecision(feed, event.requestId, event.decision);
    case "questionAnswered":
      return withAnswers(feed, event);
    case "interrupted":
      return withItems(feed, [...feed.items, { id: idOf(feed, event), kind: "interrupted" }]);
    case "turnEnded":
      return endTurn(feed, event);
    case "processExited":
      return withItems({ ...feed, runningTools: {}, shells: {}, turnStartedAt: null }, [
        ...feed.items,
        { id: idOf(feed, event), kind: "note", text: event.message },
      ]);
    case "subagentStarted":
      return startSubagent(feed, event);
    case "subagentProgress":
      return updateSubagent(feed, event.toolUseId, (item) => ({ ...item, lastTool: event.lastTool ?? item.lastTool }));
    case "subagentFinished":
      return updateSubagent(feed, event.toolUseId, (item) => ({
        ...item,
        status: event.isError ? "failed" : "completed",
        summary: event.summary || item.summary,
      }));
    case "shellBackgrounded":
      return backgroundShell(feed, event.toolUseId);
    case "shellFinished":
      return { ...feed, shells: withoutShells(feed.shells, (shell) => shell.toolUseId === event.toolUseId) };
    case "session":
    case "initialized":
    case "titleChanged":
      return feed;
  }
}

function stampToolGroup(feed: ChatFeed, toolUseId: string): ChatFeed {
  const time = clockTime();
  const items = feed.items.map((item) =>
    item.kind === "steps" && !item.time && item.steps.some((step) => step.id === toolUseId) ? { ...item, time } : item,
  );
  return withItems(feed, items);
}

export function reduceLiveFeed(feed: ChatFeed, received: LineEvent): ChatFeed {
  const event: LineEvent = { ...received, happenedAt: received.happenedAt ?? Date.now() };
  if (event.kind === "userText" && !isAutomaticText(event.text)) {
    const { text, images = [], happenedAt } = event;
    return withUserItem(feed, { id: idOf(feed, event), kind: "user", text, time: clockTime(), happenedAt, images });
  }
  const reduced = reduceFeed(feed, event);
  if (event.kind === "toolStarted") return stampToolGroup(reduced, event.toolUseId);
  if (event.kind !== "text") return reduced;
  const time = clockTime();
  const items = reduced.items.map((item) =>
    isAgentItem(item) && item.messageId === event.messageId && !item.time ? { ...item, time } : item,
  );
  return withItems(reduced, items);
}

function withUserItem(feed: ChatFeed, item: UserItem): ChatFeed {
  return { ...feed, turnStartedAt: feed.turnStartedAt ?? Date.now(), items: [...feed.items, item] };
}

export function withSentMessage(feed: ChatFeed, text: string, images: ImageAttachment[]): ChatFeed {
  const sent: UserItem = { id: newItemId(), kind: "user", text, time: clockTime(), happenedAt: Date.now(), images };
  return withUserItem(feed, sent);
}

function withDecision(feed: ChatFeed, requestId: string, decision: PermissionDecision): ChatFeed {
  const request = feed.items.find((item) => item.kind === "permission" && item.requestId === requestId);
  const remaining = withoutRequest(feed, requestId);
  if (request?.kind !== "permission" || !request.toolUseId) return remaining;
  const { toolUseId } = request;
  return {
    ...remaining,
    decisions: { ...remaining.decisions, [toolUseId]: decision },
    items: mapSteps(remaining.items, (step) => (step.id === toolUseId ? { ...step, decision } : step)),
  };
}

function withAnswers(feed: ChatFeed, event: Extract<LineEvent, { kind: "questionAnswered" }>): ChatFeed {
  const { requestId, answers, happenedAt } = event;
  const text = Object.entries(answers)
    .map(([question, answer]) => `${question}\n→ ${answer}`)
    .join("\n\n");
  return replaceRequest(feed, requestId, { id: newItemId(), kind: "user", text, time: clockTime(), happenedAt });
}


export function feedFromHistory(events: LineEvent[]): ChatFeed {
  const replayed = events.reduce(reduceFeed, EMPTY_FEED);
  return { ...replayed, runningTools: {}, shells: {}, turnStartedAt: null };
}

export function runningActivity(feed: ChatFeed): string {
  return Object.values(feed.runningTools).at(-1) ?? "";
}
