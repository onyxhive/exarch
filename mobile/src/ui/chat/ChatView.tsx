import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { isTurnActiveStatus } from "@desktop/status";
import { displayTitle } from "@desktop/tasks";
import type { FeedItem } from "@desktop/types";
import { wholeImages } from "@/hive/chatImages";
import { useChat, useChatFeed } from "@/hive/chats";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { loadChatImage } from "@/hive/imageStore";
import { useMessageJump } from "@/hive/messageJumpHooks";
import { pendingRequestIn } from "@/hive/pendingRequests";
import { useWorkspaces } from "@/hive/workspaceList";
import { useChatAgents } from "@/hive/useChatAgents";
import { useChatSeen } from "@/hive/useChatSeen";
import { QuietMark } from "../ExarchMark";
import { ScreenHeader } from "../ScreenHeader";
import { SlideArea } from "../SlideArea";
import { colors, radii, shadows, space, type } from "../theme";
import { ChatDock } from "./ChatDock";
import { ChatMenu } from "./ChatMenu";
import { chatSubtitle } from "./chatStatus";
import { crewOf, waitingLabel } from "./crew";
import { useDockMotion } from "./dockMotion";
import { SelectionWhileKeyboardClosed } from "./SelectableText";
import { Thread, useThreadList } from "./Thread";
import { rowIndexOf, ThreadRows } from "./threadRows";
import type { RowActions } from "./ThreadRowView";
import { outboxKey, useOutbox } from "./useOutbox";
import { CanResendContext, ChatImageSource } from "./UserBubble";
import { useStableList } from "./useStableList";
import { turnReplies } from "./turnReplies";
import { useTapToCloseKeyboard } from "./useTapToCloseKeyboard";
import { useThreadScroll } from "./useThreadScroll";
import { WorkingLine } from "./WorkingLine";
import { workingLabel } from "./workingLabel";

const JUMP_POSITION = 0.2;
const NO_FOLDS: ReadonlySet<string> = new Set();
const OFFLINE_EMPTY = "This chat is not saved on the phone yet. It opens when the machine is back.";
const PHOTOS_MISSING = "The photos couldn't be loaded, so nothing was sent.";
const CANNOT_RESEND_NOW = "The chat can't take a message right now, so nothing was sent.";
const EMPTY = "Nothing here yet. Write below to start.";

function isTurnItem(item: FeedItem): boolean {
  return item.kind === "user" || item.kind === "subagent" || item.kind === "permission" || item.kind === "question";
}

function toggled(folds: ReadonlySet<string>, itemId: string): ReadonlySet<string> {
  const next = new Set(folds);
  if (!next.delete(itemId)) next.add(itemId);
  return next;
}

function EmptyThread({ isLoading, isOnline }: { isLoading: boolean; isOnline: boolean }) {
  if (isLoading && isOnline) {
    return (
      <View style={styles.empty} accessible accessibilityLabel="Loading the chat">
        <QuietMark />
      </View>
    );
  }
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{isOnline ? EMPTY : OFFLINE_EMPTY}</Text>
    </View>
  );
}

export function ChatView({ hive, client, connectionId }: HiveConnection) {
  const { chatId, lineId } = useLocalSearchParams<{ chatId: string; lineId?: string }>();
  const connection = useHiveStatus(client);
  const { chat, updateChat } = useChat(client, chatId);
  useChatSeen(client, chatId, chat);
  const {
    feed,
    error,
    reportProblem,
    send,
    stop,
    dismissError,
    loadOlder,
    hasOlder,
    isLoadingOlder,
    isLoadingLatest,
    isReadingSaved,
    confirmedAskId,
  } = useChatFeed(client, chatId);
  const { workspaces } = useWorkspaces(connectionId, client);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [openFolds, setOpenFolds] = useState(NO_FOLDS);
  const [threadRows] = useState(() => new ThreadRows());
  const motion = useDockMotion();
  const list = useThreadList();
  const scroll = useThreadScroll(motion, list);
  const { toLatest, toLatestAsKeyboardLeaves, leaveLatest } = scroll;
  const tapToCloseKeyboard = useTapToCloseKeyboard();

  const isOnline = connection === "online";
  const isRunning = chat?.state === "running";
  const isTurnActive = chat !== null && isTurnActiveStatus(chat.state);
  const isBlocked = chat?.state === "permission" || chat?.state === "question";
  const canResend = isOnline && chat !== null && !isBlocked;
  const { items } = feed;

  const { delivery, post, retry, discard } = useOutbox(outboxKey(client, chatId), items, send);
  const { waiting, rowKeys } = delivery;
  const turnItems = useStableList(useMemo(() => items.filter(isTurnItem), [items]));
  const agents = useChatAgents(client, chatId, turnItems as FeedItem[]);
  const agentStatuses = useMemo(() => new Map(agents.map(({ id, status }) => [id, status])), [agents]);

  const rows = useMemo(
    () => threadRows.rowsFor({ items, waiting, rowKeys, openFolds, agentStatuses, isTurnActive, hasOlder }),
    [threadRows, items, waiting, rowKeys, openFolds, agentStatuses, isTurnActive, hasOlder],
  );

  const latestReply = useMemo(() => turnReplies(items, isTurnActive).latest, [items, isTurnActive]);
  const restingReply = waiting.length === 0 ? latestReply : null;

  const crew = useMemo(() => crewOf(agents, turnItems, isTurnActive), [agents, turnItems, isTurnActive]);
  const ask = useMemo(() => (isBlocked ? (pendingRequestIn(turnItems)?.item ?? null) : null), [isBlocked, turnItems]);
  const isAskCurrent = !isLoadingLatest || ask?.requestId === confirmedAskId;

  const jump = useMessageJump({
    lineId,
    items,
    history: { isLoading: !isOnline || isLoadingLatest || isLoadingOlder, hasOlder },
    loadOlder,
    reveal: (itemId) => {
      const index = rowIndexOf(rows, items, itemId);
      if (index === -1) return;
      leaveLatest();
      void list.current?.scrollToIndex({ index, animated: true, viewPosition: JUMP_POSITION });
    },
  });

  const isReady = rows.length > 0 && (chat !== null || !isOnline || !isLoadingLatest);

  const postMessage = useCallback<typeof post>(
    (text, images) => {
      post(text, images);
      toLatestAsKeyboardLeaves();
    },
    [post, toLatestAsKeyboardLeaves],
  );

  const canResendNow = useRef(canResend);
  useEffect(() => {
    canResendNow.current = canResend;
  }, [canResend]);

  const resend = useCallback(
    async (text: string, images: readonly unknown[]) => {
      const photos = await wholeImages(images, (ref) => loadChatImage(client, chatId, ref)).catch(() => null);
      if (!photos) return reportProblem(PHOTOS_MISSING);
      if (!canResendNow.current) return reportProblem(CANNOT_RESEND_NOW);
      Keyboard.dismiss();
      postMessage(text.trim(), photos);
    },
    [client, chatId, postMessage, reportProblem],
  );

  const openAgent = useCallback(
    (agentId: string) =>
      router.push({ pathname: "/[hiveId]/agents/[chatId]/[agentId]", params: { hiveId: hive.id, chatId, agentId } }),
    [hive.id, chatId],
  );

  const actions = useMemo(
    (): RowActions => ({
      toggleFold: (itemId) => {
        leaveLatest();
        setOpenFolds((current) => toggled(current, itemId));
      },
      openFile: (file) =>
        router.push({ pathname: "/[hiveId]/changes/[chatId]", params: { hiveId: hive.id, chatId, file } }),
      openCrew: () => router.push({ pathname: "/[hiveId]/agents/[chatId]", params: { hiveId: hive.id, chatId } }),
      retry: (id) => {
        retry(id);
        toLatest();
      },
      discard,
      resend: (text, images) => void resend(text, images),
    }),
    [hive.id, chatId, leaveLatest, toLatest, retry, discard, resend],
  );

  const imageSource = useMemo(() => ({ client, chatId }), [client, chatId]);
  const projects = workspaces?.flatMap((workspace) => workspace.projects) ?? [];
  const projectName = projects.find((project) => project.id === chat?.projectId)?.name ?? null;
  const label = workingLabel(feed, waitingLabel(crew));
  const startedAt = feed.turnStartedAt ?? (chat?.lastUserMessageAt || null);
  const footer = <WorkingLine isWorking={isRunning} label={label} startedAt={startedAt} reply={restingReply} />;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={chat ? displayTitle(chat.title) : "Chat"}
        subtitle={chatSubtitle(chat, projectName, connection)}
        onMore={() => setIsMenuOpen(true)}
      />
      <SlideArea>
        <View style={styles.thread} {...tapToCloseKeyboard}>
          {isReady ? (
            <ChatImageSource value={imageSource}>
              <CanResendContext value={canResend}>
                <SelectionWhileKeyboardClosed>
                  <Thread
                    ref={list}
                    rows={rows}
                    scroll={scroll}
                    isLoadingLatest={isLoadingLatest}
                    highlightedId={jump.highlightedId}
                    actions={actions}
                    isLoadingOlder={isLoadingOlder}
                    onLoadOlder={loadOlder}
                    footer={footer}
                  />
                </SelectionWhileKeyboardClosed>
              </CanResendContext>
            </ChatImageSource>
          ) : (
            !isReadingSaved && <EmptyThread isLoading={isLoadingLatest || rows.length > 0} isOnline={isOnline} />
          )}
          <View style={styles.topFade} pointerEvents="none" />
          {jump.note && (
            <View style={styles.note} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text style={styles.noteText}>{jump.note}</Text>
            </View>
          )}
        </View>
      </SlideArea>
      <ChatDock
        client={client}
        chatId={chatId}
        chat={chat}
        ask={ask}
        isAskCurrent={isAskCurrent}
        crew={crew}
        motion={motion}
        isOnline={isOnline}
        isAtLatest={scroll.isAtLatest}
        isReadingBack={scroll.isReadingBack}
        problem={error}
        onChatChanged={updateChat}
        onSend={postMessage}
        onStop={stop}
        onLatest={toLatest}
        onOpenAgent={openAgent}
        onDismissProblem={dismissError}
      />
      <ChatMenu
        client={client}
        hiveId={hive.id}
        chatId={chatId}
        chat={chat}
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
      />
    </View>
  );
}

const TOP_FADE = 14;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  thread: { flex: 1 },
  topFade: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: TOP_FADE,
    experimental_backgroundImage: `linear-gradient(to bottom, ${colors.background}, ${colors.backgroundClear})`,
  },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 48, paddingBottom: 140 },
  emptyText: { ...type.rowTitle, color: colors.soft, textAlign: "center" },
  note: {
    position: "absolute",
    top: space.md,
    alignSelf: "center",
    maxWidth: "90%",
    paddingHorizontal: space.lg,
    paddingVertical: space.gutter,
    borderRadius: radii.card,
    backgroundColor: colors.float,
    boxShadow: shadows.floating,
  },
  noteText: { ...type.label, color: colors.bright },
});
