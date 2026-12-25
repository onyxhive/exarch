import { useLayoutEffect, useMemo, useRef, type KeyboardEvent, type WheelEvent } from "react";
import { effortOptionsFor, modelChoices } from "../agentChoices";
import { needsRespawn, RESPAWN_LOCKED, type OptionLock } from "../liveOptions";
import { mentionTargetsOf } from "../mentions";
import type { PermissionMode } from "../permissionModes";
import { isTurnActiveStatus } from "../status";
import "../styles/code.css";
import type { FeedItem, ImageAttachment, PermissionDecision, RuleScope, RunningShell, Step, Task } from "../types";
import { suggestionSources, useCapabilities, useUltracodeAvailability } from "../useCapabilities";
import { useProjectFiles } from "../useProjectFiles";
import {
  APPROVAL_PLACEHOLDER,
  Composer,
  COMPOSER_PLACEHOLDER,
  QUESTION_PLACEHOLDER,
  RUNNING_PLACEHOLDER,
} from "./Composer";
import { ActivityTray } from "./ActivityTray";
import { AgentPicker } from "./AgentPicker";
import { ApprovalGroup } from "./ApprovalRow";
import { ChatWorkspaceControls, type AgentChoice } from "./ComposerControls";
import { FeedItemView } from "./FeedItemView";
import { MentionTargetsContext } from "./MentionText";
import { ProjectRootsContext, projectRootsOf } from "./projectPaths";
import { QuestionDrawer, useQuestionAnswers, type QuestionRequest } from "./QuestionDrawer";
import { useDockHeight } from "./useDockHeight";
import { useFeedWindow } from "./useFeedWindow";
import { pendingToolIds, useSubagentEntries, type SubagentEntry } from "./useSubagentEntries";
import { stepActivity } from "./WorkLog";
import { RestMark, WorkingRow } from "./WorkingRow";

export interface ChatActions {
  onDecide: (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) => void;
  onReply: (text: string, images: ImageAttachment[]) => Promise<boolean>;
  onAnswer: (requestId: string, answers: Record<string, string>) => void;
  onStop: () => void;
  onChangeChoice: (choice: AgentChoice) => void;
  onChangePermissionMode: (mode: PermissionMode) => void;
  onChangeFastMode: (isEnabled: boolean) => void;
  onChangeUltracode: (isEnabled: boolean) => void;
  onChangeAgent: (agent: string) => void;
  onToggleSubagentTray: () => void;
}

interface ChatViewProps {
  task: Task;
  projectPath: string | null;
  isSubagentTrayCollapsed: boolean;
  actions: ChatActions;
  sideChat?: SideChatFeedOptions;
}

export interface SideChatFeedOptions {
  onSendReplyToMain: (text: string) => void;
}

export const SIDE_CHAT_PLACEHOLDER = "Ask about this chat, @ for files";

type PermissionRequest = Extract<FeedItem, { kind: "permission" }>;

type FeedBlock = { key: string; item: FeedItem; index: number };

const HIDDEN_FEED_KINDS = new Set<FeedItem["kind"]>(["turnEnd", "subagent", "permission", "question"]);
const IDLE_ACTIVITY = "Working";
const STREAMING_ACTIVITY = "Writing";
const MS_PER_SECOND = 1000;

const TIMELINE_END_GAP = 16;
const FOLLOW_ZONE_PX = 80;
const BOTTOM_TOLERANCE_PX = 2;
const SCROLL_UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);

function distanceFromBottom(element: HTMLElement): number {
  return element.scrollHeight - element.scrollTop - element.clientHeight;
}

function isScrollUpKey(event: KeyboardEvent<HTMLElement>): boolean {
  return SCROLL_UP_KEYS.has(event.key) || (event.key === " " && event.shiftKey);
}

function hasSelectionIn(element: HTMLElement | null): boolean {
  const selection = window.getSelection();
  if (!element || !selection || selection.isCollapsed) return false;
  return element.contains(selection.anchorNode) || element.contains(selection.focusNode);
}

function pendingQuestionIn(feed: FeedItem[]): QuestionRequest | null {
  return feed.find((item): item is QuestionRequest => item.kind === "question") ?? null;
}

function turnReplyIndexes(feed: FeedItem[], isRunning: boolean): Set<number> {
  const replies = new Set<number>();
  let latestReply: number | null = null;
  feed.forEach((item, index) => {
    if (item.kind === "agent") latestReply = index;
    const endsReply = item.kind === "user" || item.kind === "turnEnd";
    if (!endsReply || latestReply === null) return;
    replies.add(latestReply);
    latestReply = null;
  });
  if (latestReply !== null && !isRunning) replies.add(latestReply);
  return replies;
}

function runningShells(task: Task): RunningShell[] {
  const awaited = pendingToolIds(task.feed);
  return task.work.shells.filter((shell) => !awaited.has(shell.toolUseId));
}

function feedBlocks(feed: FeedItem[]): FeedBlock[] {
  return feed.flatMap((item, index) => (HIDDEN_FEED_KINDS.has(item.kind) ? [] : [{ key: item.id, item, index }]));
}

function pendingApprovalsIn(feed: FeedItem[]): PermissionRequest[] {
  return feed.filter((item): item is PermissionRequest => item.kind === "permission");
}

function happenedAtOf(item: FeedItem): number | undefined {
  return item.kind === "user" || item.kind === "agent" ? item.happenedAt : undefined;
}

function workedSecondsAt(feed: FeedItem[], index: number): number | null {
  if (feed[index]?.kind !== "steps") return null;
  const startedAt = feed.slice(0, index).map(happenedAtOf).findLast((time) => time !== undefined);
  const endedAt = feed.slice(index + 1).map(happenedAtOf).find((time) => time !== undefined);
  if (startedAt === undefined || endedAt === undefined) return null;
  return Math.max(1, Math.round((endedAt - startedAt) / MS_PER_SECOND));
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function currentTurnAgentIds(feed: FeedItem[]): Set<string> {
  const turnStart = feed.findLastIndex((item) => item.kind === "user");
  return new Set(feed.slice(turnStart + 1).flatMap((item) => (item.kind === "subagent" ? [item.toolUseId] : [])));
}

function turnAgentsBySteps(feed: FeedItem[], agents: SubagentEntry[]): Map<number, SubagentEntry[]> {
  const byIndex = new Map<number, SubagentEntry[]>();
  let turnAgentIds = new Set<string>();
  let firstStepsIndex: number | null = null;
  function closeTurn() {
    const turnAgents = agents.filter((agent) => turnAgentIds.has(agent.toolUseId));
    if (firstStepsIndex !== null && turnAgents.length > 0) byIndex.set(firstStepsIndex, turnAgents);
    turnAgentIds = new Set();
    firstStepsIndex = null;
  }
  feed.forEach((item, index) => {
    if (item.kind === "user") closeTurn();
    if (item.kind === "steps") firstStepsIndex ??= index;
    if (item.kind === "subagent") turnAgentIds.add(item.toolUseId);
  });
  closeTurn();
  return byIndex;
}

function trayAgentsOf(task: Task, agents: SubagentEntry[]): SubagentEntry[] {
  const currentTurn = currentTurnAgentIds(task.feed);
  return agents.filter((agent) => agent.status === "running" || currentTurn.has(agent.toolUseId));
}

function isTrayVisible(task: Task, trayAgents: SubagentEntry[], shells: RunningShell[]): boolean {
  if (shells.length > 0 || trayAgents.some((agent) => agent.status === "running")) return true;
  return isTurnActiveStatus(task.status) && trayAgents.length > 0;
}

function liveStepIn(task: Task): Step | null {
  if (task.status !== "running" || !task.work.runningNow) return null;
  const lastSteps = task.feed.findLast((item) => item.kind === "steps");
  if (lastSteps?.kind !== "steps") return null;
  return lastSteps.steps.findLast((step) => `${step.verb} ${step.detail}` === task.work.runningNow) ?? null;
}

function workingActivity(task: Task, agents: SubagentEntry[], liveStep: Step | null): string {
  const waitingFor = agents.filter((agent) => agent.status === "running").length;
  if (waitingFor > 0) return `Waiting for ${plural(waitingFor, "agent")}`;
  const lastItem = task.feed.at(-1);
  if (lastItem?.kind === "agent" && !lastItem.isFinal) return STREAMING_ACTIVITY;
  return liveStep ? stepActivity(liveStep) : IDLE_ACTIVITY;
}

function liveStepIdWithin(item: FeedItem, liveStepId: string | null): string | null {
  if (item.kind !== "steps") return null;
  return item.steps.some((step) => step.id === liveStepId) ? liveStepId : null;
}

export function ChatView({ task, projectPath, isSubagentTrayCollapsed, actions, sideChat }: ChatViewProps) {
  const isSideChat = sideChat !== undefined;
  const scrollRef = useRef<HTMLDivElement>(null);
  const isFollowingRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const isPointerDownRef = useRef(false);
  const dockRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dockHeight = useDockHeight(dockRef);
  const { capabilities } = useCapabilities(task.command, task.projectId);
  const files = useProjectFiles({ chat: task.id });
  const sources = useMemo(() => suggestionSources(capabilities, files), [capabilities, files]);
  const mentionTargets = useMemo(() => mentionTargetsOf(sources.mentions), [sources]);
  const projectRoots = useMemo(() => projectRootsOf(task, projectPath), [task.worktreePath, projectPath]);
  const question = pendingQuestionIn(task.feed);
  const answers = useQuestionAnswers(question);
  const liveStep = liveStepIn(task);
  const liveStepId = liveStep?.id ?? null;
  const pendingApprovals = pendingApprovalsIn(task.feed);
  const shortcutRequestId = isSideChat ? null : (pendingApprovals[0]?.requestId ?? null);
  const lastItem = task.feed.at(-1);
  const scrollKey = lastItem?.kind === "agent" ? lastItem.markdown.length : 0;
  const isRunning = task.status === "running";
  const turnReplies = turnReplyIndexes(task.feed, isRunning);
  const feedWindow = useFeedWindow(feedBlocks(task.feed), scrollRef);
  const agents = useSubagentEntries(task);
  const trayAgents = trayAgentsOf(task, agents);
  const turnAgents = turnAgentsBySteps(task.feed, agents);
  const shells = runningShells(task);
  const models = capabilities?.models ?? [];
  const efforts = effortOptionsFor(models.find((model) => model.value === task.model));
  const { provider, command, model, effort } = task;
  const choice: AgentChoice = { provider, command, model, effort };
  const isTurnActive = isTurnActiveStatus(task.status);
  const lockReasonFor: OptionLock = (change) =>
    isTurnActive && needsRespawn(task, change) ? RESPAWN_LOCKED : undefined;

  function scrollToBottom(behavior: ScrollBehavior = "instant") {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior });
  }

  useLayoutEffect(() => {
    isFollowingRef.current = true;
    lastScrollTopRef.current = 0;
    scrollToBottom();
  }, [task.id]);

  useLayoutEffect(() => {
    if (!isFollowingRef.current || hasSelectionIn(scrollRef.current)) return;
    scrollToBottom();
  }, [task.feed.length, scrollKey, isRunning, dockHeight]);

  useLayoutEffect(() => {
    const content = contentRef.current;
    const scroller = scrollRef.current;
    if (!content || !scroller) return;
    const observer = new ResizeObserver(() => {
      if (isFollowingRef.current && !hasSelectionIn(scroller)) scrollToBottom();
    });
    observer.observe(content);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  function stopFollowing(element: HTMLElement) {
    if (element.scrollTop > 0) isFollowingRef.current = false;
  }

  function stopFollowingOnWheelUp(event: WheelEvent<HTMLDivElement>) {
    if (event.deltaY < 0) stopFollowing(event.currentTarget);
  }

  function stopFollowingOnScrollUpKey(event: KeyboardEvent<HTMLDivElement>) {
    if (isScrollUpKey(event)) stopFollowing(event.currentTarget);
  }

  function holdPointer() {
    isPointerDownRef.current = true;
    window.addEventListener("pointerup", () => (isPointerDownRef.current = false), { once: true });
  }

  function followScrollIntent(element: HTMLDivElement) {
    const hasScrolledUp = element.scrollTop < lastScrollTopRef.current;
    lastScrollTopRef.current = element.scrollTop;
    const distance = distanceFromBottom(element);
    const isAtBottom = distance <= BOTTOM_TOLERANCE_PX;
    const isNearBottom = distance <= FOLLOW_ZONE_PX;
    if (hasScrolledUp && isPointerDownRef.current) isFollowingRef.current = false;
    if (isAtBottom || (isNearBottom && !hasScrolledUp)) isFollowingRef.current = true;
    feedWindow.track(element, isFollowingRef.current);
  }

  function submit(text: string, images: ImageAttachment[]): Promise<boolean> {
    isFollowingRef.current = true;
    scrollToBottom("smooth");
    if (!question) return actions.onReply(text, images);
    const completed = answers.submit(text);
    if (completed) actions.onAnswer(question.requestId, completed);
    return Promise.resolve(true);
  }

  const isUltracodeAvailable = useUltracodeAvailability(task.command, task.projectId, task.model);
  const ultracodeToggle = { isEnabled: task.ultracode, onChange: actions.onChangeUltracode };
  const agentControls = (
    <AgentPicker
      choice={choice}
      models={modelChoices(models)}
      efforts={efforts}
      permissionMode={task.permissionMode}
      side="top"
      align="end"
      lockReasonFor={lockReasonFor}
      onChange={(update) => actions.onChangeChoice({ ...choice, ...update })}
      onPermissionModeChange={actions.onChangePermissionMode}
      fastMode={{ isEnabled: task.fastMode, onChange: actions.onChangeFastMode }}
      ultracode={isUltracodeAvailable ? ultracodeToggle : undefined}
      agentType={{ agents: capabilities?.agents ?? [], agent: task.agent, onChange: actions.onChangeAgent }}
    />
  );

  const controls = <ChatWorkspaceControls worktreePath={task.worktreePath} />;
  const approvalsAsk = pendingApprovals.length > 0 && (
    <ApprovalGroup requests={pendingApprovals} shortcutRequestId={shortcutRequestId} onDecide={actions.onDecide} />
  );
  const composerPlaceholder = question
    ? QUESTION_PLACEHOLDER
    : approvalsAsk
      ? APPROVAL_PLACEHOLDER
      : isRunning
        ? RUNNING_PLACEHOLDER
        : isSideChat
          ? SIDE_CHAT_PLACEHOLDER
          : COMPOSER_PLACEHOLDER;
  const askDrawer =
    question || approvalsAsk ? (
      <>
        {approvalsAsk}
        {question && <QuestionDrawer answers={answers} />}
      </>
    ) : undefined;

  return (
    <ProjectRootsContext value={projectRoots}>
      <MentionTargetsContext value={mentionTargets}>
        <div className="chat-view relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            data-feed-scroller
            onWheel={stopFollowingOnWheelUp}
            onKeyDown={stopFollowingOnScrollUpKey}
            onPointerDown={holdPointer}
            onScroll={(event) => followScrollIntent(event.currentTarget)}
            style={{ paddingBottom: dockHeight + TIMELINE_END_GAP }}
            className="details-clear scroll-fade-top min-h-0 flex-1 overflow-y-auto px-5 [overflow-anchor:none]"
          >
            {task.feed.length === 0 && !isRunning && (
              <div className="flex h-full items-center justify-center">
                <p className="text-sm text-soft">Send a message to start the conversation.</p>
              </div>
            )}
            <div ref={contentRef} className="mx-auto w-full max-w-(--chat-content-max-width) pt-4">
              {feedWindow.shown.map((block) => (
                <FeedItemView
                  key={block.key}
                  chatId={task.id}
                  item={block.item}
                  liveStepId={liveStepIdWithin(block.item, liveStepId)}
                  workedSeconds={workedSecondsAt(task.feed, block.index)}
                  isTurnReply={turnReplies.has(block.index)}
                  turnAgents={turnAgents.get(block.index)}
                  onSendToMain={sideChat?.onSendReplyToMain}
                />
              ))}
              {isRunning && (
                <WorkingRow
                  key={task.id}
                  since={task.workingSince}
                  activity={workingActivity(task, trayAgents, liveStep)}
                />
              )}
              {!isRunning && task.feed.length > 0 && <RestMark />}
            </div>
          </div>
          <div
            ref={dockRef}
            className="details-clear pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-background px-5 pt-2 pb-4"
          >
            <div className="pointer-events-auto">
              {!isSideChat && (
                <ActivityTray
                  agents={trayAgents}
                  shells={shells}
                  isVisible={isTrayVisible(task, trayAgents, shells)}
                  isOpen={!isSubagentTrayCollapsed}
                  onToggleOpen={actions.onToggleSubagentTray}
                />
              )}
              <Composer
                key={task.id}
                draftKey={task.id}
                variant="reply"
                placeholder={composerPlaceholder}
                suggestionSources={sources}
                onSubmit={submit}
                controls={isSideChat ? undefined : controls}
                agentControls={isSideChat ? undefined : agentControls}
                drawer={askDrawer}
                canSubmitEmpty={question !== null && answers.canSubmit("")}
                submitLabel={question ? "Submit answer" : undefined}
                onStop={isRunning ? actions.onStop : undefined}
                voice={question || isSideChat ? undefined : { kind: "chat", chatId: task.id }}
              />
            </div>
          </div>
        </div>
      </MentionTargetsContext>
    </ProjectRootsContext>
  );
}
