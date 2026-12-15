import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatOptions } from "@desktop/api";
import { runningActivity } from "@desktop/feed";
import { needsRespawn, RESPAWN_LOCKED } from "@desktop/liveOptions";
import { isTurnActiveStatus } from "@desktop/status";
import { displayTitle } from "@desktop/tasks";
import type { Chat, FeedItem } from "@desktop/types";
import { useChat, useChatFeed } from "@/hive/chats";
import { errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { FollowLatest } from "@/hive/followLatest";
import { useMessageJump } from "@/hive/messageJumpHooks";
import { useHiveCapabilities, useHiveUltracode } from "@/hive/optionsHooks";
import { usePhotoAttachments } from "@/hive/photoAttachments";
import { useVoiceMessage } from "@/hive/voiceMessage";
import { AgentOptionControls } from "@/ui/AgentOptionControls";
import { Banner } from "@/ui/Banner";
import { ChatShortcuts } from "@/ui/ChatShortcuts";
import { FeedItemView } from "@/ui/FeedItemView";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { AttachPhotoButton, PendingPhotos } from "@/ui/PhotoAttachments";
import { colors, fonts, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "@/ui/theme";
import { useKeyboardVisible } from "@/ui/useKeyboardVisible";
import { ChatImageSourceContext } from "@/ui/UserImages";
import { MicButton, RecordingBar } from "@/ui/VoiceControls";

const NEAR_BOTTOM_PX = 80;
const SCROLL_THROTTLE_MS = 100;
const COMPOSER_MAX_HEIGHT = 160;
const OLDER_PAGE_THRESHOLD_SCREENS = 0.5;
const KEEP_READING_POSITION = { minIndexForVisible: 1 };
const OFFLINE_PLACEHOLDER = "Offline. You can read but not send";
const REVEAL_RETRY_MS = 120;
const REVEAL_POSITION = 0.5;

interface RevealFailure {
  index: number;
  averageItemLength: number;
}

function distanceFromLatest(event: NativeSyntheticEvent<NativeScrollEvent>): number {
  return event.nativeEvent.contentOffset.y;
}

function feedItemKey(item: FeedItem): string {
  return item.id;
}

function optionsOf(chat: Chat): ChatOptions {
  const { command, model, effort, permissionMode, fastMode, ultracode, agent } = chat;
  return { command, model, effort, permissionMode, fastMode, ultracode, agent };
}

function WorkingRow({ activity }: { activity: string | null }) {
  return (
    <View style={styles.working}>
      <ActivityIndicator size="small" color={colors.working} accessibilityLabel="Agent is working" />
      <Text style={styles.workingText} numberOfLines={1}>
        Working{activity ? <Text style={styles.workingActivity}>{`  ${activity}`}</Text> : null}
      </Text>
    </View>
  );
}

interface SendButtonProps {
  canSend: boolean;
  canStop: boolean;
  onSend: () => void;
  onStop: () => void;
}

function SendButton({ canSend, canStop, onSend, onStop }: SendButtonProps) {
  if (canStop) {
    return (
      <Pressable
        style={({ pressed }) => [styles.roundButton, styles.stop, pressed && styles.roundPressed]}
        onPress={onStop}
        accessibilityRole="button"
        accessibilityLabel="Stop the agent"
      >
        <Icon name="stop" color={colors.window} />
      </Pressable>
    );
  }
  return (
    <Pressable
      style={({ pressed }) => [
        styles.roundButton,
        canSend ? styles.send : styles.sendIdle,
        pressed && styles.roundPressed,
      ]}
      onPress={onSend}
      disabled={!canSend}
      accessibilityRole="button"
      accessibilityLabel="Send message"
      accessibilityState={{ disabled: !canSend }}
    >
      <Icon name="arrowUp" color={canSend ? colors.primaryForeground : colors.secondaryLabel} />
    </Pressable>
  );
}

function Conversation({ hive, client }: HiveConnection) {
  const { chatId, lineId } = useLocalSearchParams<{ chatId: string; lineId?: string }>();
  const status = useHiveStatus(client);
  const { chat, updateChat } = useChat(client, chatId);
  const chatFeed = useChatFeed(client, chatId);
  const { feed, error, isShowingSaved, dismissError, send, stop, decide, answer, loadOlder, isLoadingOlder } = chatFeed;
  const [optionError, setOptionError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [follow] = useState(() => new FollowLatest(NEAR_BOTTOM_PX));
  const [isFollowingLatest, setIsFollowingLatest] = useState(true);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const isKeyboardVisible = useKeyboardVisible();
  const list = useRef<FlatList<FeedItem>>(null);
  const newestFirst = useMemo(() => [...feed.items].reverse(), [feed.items]);
  const imageSource = useMemo(() => ({ client, chatId }), [client, chatId]);
  const isRunning = chat?.state === "running";
  const activity = runningActivity(feed);
  const isOnline = status === "online";
  const attachments = usePhotoAttachments(setOptionError);
  const hasDraft = draft.trim() !== "" || attachments.photos.length > 0;
  const voice = useVoiceMessage({
    client,
    isOnline,
    onError: setOptionError,
    deliver: (upload) => client.call("send_voice_message", { chatId, ...upload }),
  });
  const isVoiceActive = voice.hold.phase !== "idle";
  const { capabilities } = useHiveCapabilities(client, chat?.command ?? "", chat?.projectId);
  const isUltracodeAvailable = useHiveUltracode(client, chat?.command ?? "", chat?.projectId, chat?.model ?? "");
  const optionLists = {
    models: capabilities?.models ?? [],
    agents: capabilities?.agents ?? [],
    isUltracodeAvailable,
  };
  const jump = useMessageJump({
    lineId,
    items: feed.items,
    history: {
      isLoading: !isOnline || chatFeed.isLoadingLatest || isLoadingOlder,
      hasOlder: chatFeed.hasOlder,
    },
    loadOlder,
    reveal: revealItem,
  });
  const { highlightedId } = jump;

  const renderFeedItem = useCallback(
    ({ item }: ListRenderItemInfo<FeedItem>) => (
      <View style={item.id === highlightedId && styles.highlighted}>
        <FeedItemView
          item={item}
          isStreaming={isRunning && item.kind === "agent" && !item.isFinal}
          onDecide={decide}
          onAnswer={answer}
        />
      </View>
    ),
    [isRunning, decide, answer, highlightedId],
  );

  function scrollToIndex(index: number) {
    list.current?.scrollToIndex({ index, animated: true, viewPosition: REVEAL_POSITION });
  }

  function revealItem(itemId: string) {
    const index = newestFirst.findIndex((item) => item.id === itemId);
    if (index === -1) return;
    if (index > 0) follow.jumpedAway();
    showFollowState();
    scrollToIndex(index);
  }

  function retryReveal({ index, averageItemLength }: RevealFailure) {
    list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
    setTimeout(() => scrollToIndex(index), REVEAL_RETRY_MS);
  }

  function showFollowState() {
    setIsFollowingLatest(follow.isFollowingLatest());
  }

  function startUserScroll() {
    follow.userScrollStarted();
  }

  function endUserScroll() {
    follow.userScrollEnded();
  }

  function trackScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    follow.scrolled(distanceFromLatest(event));
    showFollowState();
  }

  async function changeOptions(change: Partial<ChatOptions>) {
    if (!chat) return;
    const current = optionsOf(chat);
    if (isTurnActiveStatus(chat.state) && needsRespawn(current, change)) {
      setOptionError(RESPAWN_LOCKED);
      return;
    }
    try {
      updateChat(await client.call<Chat>("update_chat_options", { chatId, options: { ...current, ...change } }));
    } catch (failure) {
      setOptionError(errorMessage(failure));
    }
  }

  function jumpToLatest() {
    follow.jumpedToLatest();
    showFollowState();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  }

  function submit() {
    const text = draft.trim();
    const { photos } = attachments;
    if (!hasDraft || !isOnline || attachments.isPreparing) return;
    setDraft("");
    attachments.clear();
    jumpToLatest();
    void send(text, photos);
  }

  function dismissErrors() {
    setOptionError(null);
    dismissError();
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen
        options={{
          title: chat ? displayTitle(chat.title) : "Session",
          headerRight: () => <ChatShortcuts hiveId={hive.id} chatId={chatId} />,
        }}
      />
      <Banner
        status={status}
        error={optionError ?? error}
        onDismiss={dismissErrors}
        isShowingSaved={isShowingSaved}
      />
      <ChatImageSourceContext value={imageSource}>
        <View style={styles.screen}>
          <FlatList
            ref={list}
            inverted
            data={newestFirst}
            keyExtractor={feedItemKey}
            renderItem={renderFeedItem}
            contentContainerStyle={styles.feed}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            scrollEventThrottle={SCROLL_THROTTLE_MS}
            maintainVisibleContentPosition={isFollowingLatest ? undefined : KEEP_READING_POSITION}
            onScrollBeginDrag={startUserScroll}
            onScrollEndDrag={endUserScroll}
            onMomentumScrollBegin={startUserScroll}
            onMomentumScrollEnd={endUserScroll}
            onScroll={trackScroll}
            onEndReached={loadOlder}
            onEndReachedThreshold={OLDER_PAGE_THRESHOLD_SCREENS}
            onScrollToIndexFailed={retryReveal}
            ListHeaderComponent={isRunning ? <WorkingRow activity={activity} /> : undefined}
            ListFooterComponent={
              isLoadingOlder ? (
                <ActivityIndicator color={colors.secondaryLabel} accessibilityLabel="Loading earlier messages" />
              ) : undefined
            }
          />
          {jump.note && (
            <View style={styles.jumpNote} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text style={styles.jumpNoteText}>{jump.note}</Text>
            </View>
          )}
          {!isFollowingLatest && (
            <Pressable
              style={({ pressed }) => [styles.latest, pressed && styles.latestPressed]}
              onPress={jumpToLatest}
              hitSlop={space.xs}
              accessibilityRole="button"
              accessibilityLabel="Jump to latest"
            >
              <Icon name="chevronDown" size={SMALL_ICON_SIZE} />
              <Text style={styles.latestLabel}>Latest</Text>
            </Pressable>
          )}
        </View>
      </ChatImageSourceContext>
      <View style={[styles.dock, { paddingBottom: isKeyboardVisible ? space.sm : Math.max(insets.bottom, space.sm) }]}>
        {chat && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.options}
          >
            <AgentOptionControls look="chip" options={optionsOf(chat)} lists={optionLists} onChange={changeOptions} />
          </ScrollView>
        )}
        <PendingPhotos attachments={attachments} />
        <View style={styles.composer}>
          {!isVoiceActive && <AttachPhotoButton attachments={attachments} isEnabled={isOnline} />}
          {isVoiceActive ? (
            <RecordingBar voice={voice} />
          ) : (
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={isOnline ? "Message the agent" : OFFLINE_PLACEHOLDER}
              placeholderTextColor={colors.placeholder}
              selectionColor={colors.selection}
              cursorColor={colors.foreground}
              multiline
              accessibilityLabel="Message"
            />
          )}
          {voice.isSupported && (!hasDraft || isVoiceActive) && <MicButton voice={voice} isEnabled={isOnline} />}
          <SendButton
            canSend={hasDraft && isOnline && !attachments.isPreparing}
            canStop={isRunning && !hasDraft && isOnline}
            onSend={submit}
            onStop={stop}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

export default function ChatScreen() {
  return <HiveGate render={(connection) => <Conversation {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  feed: { gap: space.lg, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.lg },
  working: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: TOUCH_TARGET - space.md },
  workingText: { flex: 1, ...type.label, color: colors.working, fontWeight: "500" },
  workingActivity: { color: colors.secondaryLabel, fontWeight: "400" },
  latest: {
    position: "absolute",
    alignSelf: "center",
    bottom: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    height: TOUCH_TARGET - space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.message,
  },
  latestPressed: { backgroundColor: colors.card },
  highlighted: {
    marginHorizontal: -space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radii.card,
    backgroundColor: colors.inlineCode,
  },
  jumpNote: {
    position: "absolute",
    alignSelf: "center",
    top: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.message,
  },
  jumpNoteText: { ...type.label, color: colors.foreground },
  latestLabel: { ...type.label, color: colors.foreground, fontWeight: "500" },
  dock: {
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  options: { gap: space.sm, paddingHorizontal: space.md },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: space.sm, paddingHorizontal: space.md },
  input: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    maxHeight: COMPOSER_MAX_HEIGHT,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: TOUCH_TARGET / 2,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.card,
    color: colors.foreground,
    fontFamily: fonts.sans,
    fontSize: type.reading.fontSize,
  },
  roundButton: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  send: { backgroundColor: colors.primary },
  sendIdle: { backgroundColor: colors.message },
  stop: { backgroundColor: colors.foreground },
  roundPressed: { opacity: 0.8 },
});
