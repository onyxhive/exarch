import { useState } from "react";
import { Keyboard, KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { router, useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AwakeContext } from "@/hive/AwakeContext";
import { MAX_SEARCH_CHARS, snippetOf, type ChatSearchHit } from "@/hive/chatSearch";
import { useChatSearch } from "@/hive/chatSearchHooks";
import type { HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/workspaceList";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { HiveGate } from "@/ui/HiveGate";
import { ChatRowContent } from "@/ui/home/ChatRow";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { openChat } from "@/ui/home/links";
import { SkeletonRows } from "@/ui/home/SectionRows";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { RoundButton } from "@/ui/RoundButton";
import { colors, radii, shadows, sizes, space, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

const keyOf = (hit: ChatSearchHit) => hit.chat.id;

function Search({ hive, client, connectionId }: HiveConnection) {
  const insets = useSafeAreaInsets();
  const status = useSettledStatus(client);
  const [query, setQuery] = useState("");
  const { text, page, isLoading, error, loadMore } = useChatSearch(client, query, status === "online");
  const { workspaces } = useWorkspaces(connectionId, client);
  const now = useNow();
  const workspaceNames = new Map(workspaces?.map((workspace) => [workspace.id, workspace.name]));
  const hits = page?.hits ?? [];
  const isOffline = status !== "online" && status !== "connecting";
  const hasHits = text !== "" && hits.length > 0 && !isOffline;

  function emptyText(): { title: string; detail?: string } | null {
    if (isOffline) return { title: `${hive.name} is offline`, detail: "Search works when it is back online." };
    if (error) return { title: "Search did not work", detail: error };
    if (text === "") return { title: "Search your chats", detail: `Titles and messages on ${hive.name}` };
    return isLoading || page === null ? null : { title: "No chats found", detail: "Try a shorter word." };
  }

  function openHit({ lineId }: ChatSearchHit, chat: ChatSearchHit["chat"]) {
    Keyboard.dismiss();
    openChat(hive.id, chat, lineId);
  }

  function renderHit({ item }: { item: ChatSearchHit }) {
    return (
      <ChatRowContent
        chat={item.chat}
        note={snippetOf(item) ?? workspaceNames.get(item.chat.workspaceId) ?? ""}
        now={now}
        onOpen={(chat) => openHit(item, chat)}
      />
    );
  }

  const empty = hasHits ? null : emptyText();

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <View style={[styles.header, { marginTop: insets.top }]}>
        <RoundButton icon="back" label="Back" onPress={router.back} />
        <View style={styles.field}>
          <Icon name="search" color={colors.soft} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor={colors.soft}
            selectionColor={colors.selection}
            cursorColor={colors.bright}
            accessibilityLabel="Search chats"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={MAX_SEARCH_CHARS}
            returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss}
          />
          {query !== "" && (
            <PressableScale style={styles.clear} onPress={() => setQuery("")} accessibilityLabel="Clear search">
              <Icon name="close" size={18} color={colors.soft} />
            </PressableScale>
          )}
        </View>
      </View>
      {hasHits && (
        <FlashList
          data={hits}
          renderItem={renderHit}
          extraData={renderHit}
          keyExtractor={keyOf}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingTop: space.sm, paddingBottom: insets.bottom + space.xl }}
          onEndReached={loadMore}
        />
      )}
      {empty && <HomeEmpty {...empty} />}
      {!hasHits && !empty && <SkeletonRows label="Searching" />}
    </KeyboardAvoidingView>
  );
}

export default function SearchScreen() {
  return (
    <AwakeContext value={useIsFocused()}>
      <HiveGate render={(connection) => <Search {...connection} />} />
    </AwakeContext>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
  },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: sizes.roundButton,
    paddingLeft: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
  },
  input: {
    flex: 1,
    minHeight: sizes.roundButton,
    paddingVertical: 0,
    fontFamily: type.action.fontFamily,
    fontSize: type.action.fontSize,
    color: colors.bright,
  },
  clear: {
    width: sizes.roundButton,
    height: sizes.roundButton,
    alignItems: "center",
    justifyContent: "center",
  },
});
