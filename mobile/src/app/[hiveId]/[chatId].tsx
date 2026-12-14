import { useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatOptions } from "@desktop/api";
import { runningActivity } from "@desktop/feed";
import { needsRespawn, RESPAWN_LOCKED, type OptionChange } from "@desktop/liveOptions";
import type { PermissionMode } from "@desktop/permissionModes";
import { displayTitle } from "@desktop/tasks";
import type { Chat, FeedItem } from "@desktop/types";
import { useChatFeed, useChats } from "@/hive/chats";
import { errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { Banner } from "@/ui/Banner";
import { Dropdown } from "@/ui/Dropdown";
import { FeedItemView } from "@/ui/FeedItemView";
import { HiveGate } from "@/ui/HiveGate";
import { EFFORT_OPTIONS, PERMISSION_MODE_OPTIONS } from "@/ui/options";
import { colors } from "@/ui/theme";

const NEAR_BOTTOM_PX = 80;
const SCROLL_THROTTLE_MS = 100;

function isScrolledNearBottom(event: NativeSyntheticEvent<NativeScrollEvent>): boolean {
  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  return contentSize.height - contentOffset.y - layoutMeasurement.height < NEAR_BOTTOM_PX;
}

function optionsOf(chat: Chat): ChatOptions {
  const { command, model, effort, permissionMode, fastMode, ultracode } = chat;
  return { command, model, effort, permissionMode, fastMode, ultracode };
}

function Conversation({ client }: HiveConnection) {
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const status = useHiveStatus(client);
  const { chats, upsertChat } = useChats(client);
  const { feed, error, dismissError, send, stop, decide, answer } = useChatFeed(client, chatId);
  const [optionError, setOptionError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<FeedItem>>(null);
  const isNearBottom = useRef(true);
  const chat = chats.find((candidate) => candidate.id === chatId);
  const isRunning = chat?.state === "running";
  const activity = runningActivity(feed);

  async function changeOptions(change: OptionChange) {
    if (!chat) return;
    const current = optionsOf(chat);
    if (isRunning && needsRespawn(current, change)) {
      setOptionError(RESPAWN_LOCKED);
      return;
    }
    try {
      upsertChat(await client.call<Chat>("update_chat_options", { chatId, options: { ...current, ...change } }));
    } catch (failure) {
      setOptionError(errorMessage(failure));
    }
  }

  function submit() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    isNearBottom.current = true;
    void send(text);
  }

  function dismissErrors() {
    setOptionError(null);
    dismissError();
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: chat ? displayTitle(chat.title) : "Session" }} />
      <Banner status={status} error={optionError ?? error} onDismiss={dismissErrors} />
      <FlatList
        ref={list}
        data={feed.items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <FeedItemView item={item} onDecide={decide} onAnswer={answer} />}
        contentContainerStyle={styles.feed}
        scrollEventThrottle={SCROLL_THROTTLE_MS}
        onScroll={(event) => {
          isNearBottom.current = isScrolledNearBottom(event);
        }}
        onContentSizeChange={() => isNearBottom.current && list.current?.scrollToEnd({ animated: false })}
        ListFooterComponent={
          isRunning ? <Text style={styles.working}>Working{activity ? ` · ${activity}` : "…"}</Text> : undefined
        }
      />
      {chat && (
        <View style={styles.options}>
          <Dropdown
            label="Effort"
            value={chat.effort}
            options={EFFORT_OPTIONS}
            onChange={(effort) => changeOptions({ effort })}
          />
          <Dropdown<PermissionMode>
            label="Permissions"
            value={chat.permissionMode}
            options={PERMISSION_MODE_OPTIONS}
            onChange={(permissionMode) => changeOptions({ permissionMode })}
          />
        </View>
      )}
      <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder="Message the agent"
          placeholderTextColor={colors.placeholder}
          multiline
          accessibilityLabel="Message"
        />
        {isRunning && !draft.trim() ? (
          <Pressable style={styles.stop} onPress={stop} accessibilityRole="button">
            <Text style={styles.actionLabel}>Stop</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[styles.send, !draft.trim() && styles.disabled]}
            onPress={submit}
            disabled={!draft.trim()}
            accessibilityRole="button"
          >
            <Text style={styles.actionLabel}>Send</Text>
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

export default function ChatScreen() {
  return <HiveGate render={(connection) => <Conversation {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  feed: { gap: 12, padding: 16 },
  working: { color: colors.working, fontSize: 13 },
  options: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  input: {
    flex: 1,
    maxHeight: 160,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.card,
    color: colors.foreground,
    fontSize: 16,
  },
  send: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.primary },
  stop: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.failed },
  actionLabel: { color: colors.primaryForeground, fontSize: 15, fontWeight: "600" },
  disabled: { opacity: 0.4 },
});
