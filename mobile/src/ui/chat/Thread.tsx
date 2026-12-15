import { useEffect, useRef, useState, type ReactElement, type Ref } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import { colors, space } from "../theme";
import { lastUserRow, type ThreadRow } from "./threadRows";
import { ThreadRowView, type RowActions } from "./ThreadRowView";
import { ThreadScrollerContext, ThreadScrollView } from "./ThreadScrollView";
import type { useThreadScroll } from "./useThreadScroll";

interface ThreadProps {
  ref: Ref<FlashListRef<ThreadRow>>;
  rows: readonly ThreadRow[];
  scroll: ReturnType<typeof useThreadScroll>;
  startsAtLatest: boolean;
  highlightedId: string | null;
  actions: RowActions;
  hasOlder: boolean;
  isLoadingOlder: boolean;
  onLoadOlder: () => void;
  footer: ReactElement;
}

const OLDER_PAGE_SCREENS = 1;
const DRAW_AHEAD = 600;
const SCROLL_EVENT_MS = 16;

function rowKey(row: ThreadRow): string {
  return row.key;
}

function rowType(row: ThreadRow): string {
  return row.kind === "leaf" ? row.leaf.content.kind : row.kind;
}

export function offsetAbove(row: ThreadRow | undefined): number {
  return Math.min(0, (row?.gap ?? 0) - space.xl);
}

export function Thread({
  ref,
  rows,
  scroll,
  startsAtLatest,
  highlightedId,
  actions,
  hasOlder,
  isLoadingOlder,
  onLoadOlder,
  footer,
}: ThreadProps) {
  const { threadScroller, listeners, begin } = scroll;
  const [firstShown] = useState(() => (startsAtLatest ? rows.length - 1 : Math.max(0, lastUserRow(rows))));
  const [opensAtLatest] = useState(startsAtLatest);

  useEffect(() => begin(opensAtLatest), [begin, opensAtLatest]);

  const renderRow = ({ item }: ListRenderItemInfo<ThreadRow>) => (
    <ThreadRowView row={item} isHighlighted={item.itemId === highlightedId} actions={actions} />
  );

  return (
    <ThreadScrollerContext value={threadScroller}>
      <FlashList
        ref={ref}
        data={rows}
        renderItem={renderRow}
        keyExtractor={rowKey}
        getItemType={rowType}
        initialScrollIndex={firstShown}
        initialScrollIndexParams={opensAtLatest ? undefined : { viewOffset: offsetAbove(rows[firstShown]) }}
        renderScrollComponent={ThreadScrollView}
        drawDistance={DRAW_AHEAD}
        scrollEventThrottle={SCROLL_EVENT_MS}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollEndDrag={listeners.onScrollEndDrag}
        onMomentumScrollBegin={listeners.onMomentumScrollBegin}
        onMomentumScrollEnd={listeners.onMomentumScrollEnd}
        onStartReached={onLoadOlder}
        onStartReachedThreshold={OLDER_PAGE_SCREENS}
        ListHeaderComponent={
          <View style={hasOlder ? styles.older : styles.top}>
            {isLoadingOlder && <ActivityIndicator color={colors.soft} accessibilityLabel="Loading earlier messages" />}
          </View>
        }
        ListFooterComponent={footer}
      />
    </ThreadScrollerContext>
  );
}

export function useThreadList() {
  return useRef<FlashListRef<ThreadRow>>(null);
}

const styles = StyleSheet.create({
  top: { height: space.xl },
  older: { height: 48, alignItems: "center", justifyContent: "center" },
});
