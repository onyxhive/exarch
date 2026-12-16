import { useLayoutEffect, useRef, useState, type ReactElement, type Ref } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import { colors, space } from "../theme";
import type { ThreadRow } from "./threadRows";
import { ThreadRowView, type RowActions } from "./ThreadRowView";
import { ThreadScrollerContext, ThreadScrollView } from "./ThreadScrollView";
import type { useThreadScroll } from "./useThreadScroll";

interface ThreadProps {
  ref: Ref<FlashListRef<ThreadRow>>;
  rows: readonly ThreadRow[];
  scroll: ReturnType<typeof useThreadScroll>;
  isLoadingLatest: boolean;
  highlightedId: string | null;
  actions: RowActions;
  isLoadingOlder: boolean;
  onLoadOlder: () => void;
  footer: ReactElement;
}

const OLDER_PAGE_SCREENS = 1;
const DRAW_AHEAD = 600;
const SCROLL_EVENT_MS = 16;
const ROWS_ABOVE_MS = 60;
const PAST_THE_END = { viewOffset: 1_000_000 };

function rowKey(row: ThreadRow): string {
  return row.key;
}

function rowType(row: ThreadRow): string {
  return row.kind === "leaf" ? row.leaf.content.kind : row.kind;
}

export function Thread({
  ref,
  rows,
  scroll,
  isLoadingLatest,
  highlightedId,
  actions,
  isLoadingOlder,
  onLoadOlder,
  footer,
}: ThreadProps) {
  const { threadScroller, listeners, settle } = scroll;
  const [firstShown] = useState(rows.length - 1);
  const [isPlaced, setIsPlaced] = useState(false);

  useLayoutEffect(() => settle(), [settle, isLoadingLatest, isLoadingOlder]);

  const renderRow = ({ item }: ListRenderItemInfo<ThreadRow>) => (
    <ThreadRowView row={item} isHighlighted={item.itemId === highlightedId} actions={actions} />
  );

  return (
    <ThreadScrollerContext value={threadScroller}>
      <FlashList
        ref={ref}
        style={!isPlaced && styles.unplaced}
        data={rows}
        renderItem={renderRow}
        keyExtractor={rowKey}
        getItemType={rowType}
        initialScrollIndex={firstShown}
        initialScrollIndexParams={PAST_THE_END}
        onLoad={() => void setTimeout(() => setIsPlaced(true), ROWS_ABOVE_MS)}
        renderScrollComponent={ThreadScrollView}
        drawDistance={DRAW_AHEAD}
        scrollEventThrottle={SCROLL_EVENT_MS}
        keyboardShouldPersistTaps="always"
        onScrollEndDrag={listeners.onScrollEndDrag}
        onMomentumScrollBegin={listeners.onMomentumScrollBegin}
        onMomentumScrollEnd={listeners.onMomentumScrollEnd}
        onStartReached={onLoadOlder}
        onStartReachedThreshold={OLDER_PAGE_SCREENS}
        ListHeaderComponent={
          <View style={styles.top}>
            {isLoadingOlder && (
              <View style={styles.older}>
                <ActivityIndicator color={colors.soft} accessibilityLabel="Loading earlier messages" />
              </View>
            )}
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
  unplaced: { opacity: 0 },
  top: { height: space.xl },
  older: { position: "absolute", left: 0, right: 0, height: 48, alignItems: "center", justifyContent: "center" },
});
