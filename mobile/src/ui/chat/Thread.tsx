import { useLayoutEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list";
import { colors, space } from "../theme";
import { LivePreviews, LivePreviewsContext } from "./livePreviews";
import type { ThreadRow } from "./threadRows";
import { ThreadRowView, type RowActions } from "./ThreadRowView";
import { ThreadScrollerContext, ThreadScrollView } from "./ThreadScrollView";
import type { useThreadScroll } from "./useThreadScroll";

interface ThreadProps {
  ref: RefObject<FlashListRef<ThreadRow> | null>;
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
const VIEWABILITY = { itemVisiblePercentThreshold: 20, minimumViewTime: 250 };
const PAST_THE_END = { viewOffset: 1_000_000 };

function rowKey(row: ThreadRow): string {
  return row.key;
}

function rowType(row: ThreadRow): string {
  return row.kind === "leaf" ? row.leaf.content.kind : row.kind;
}

function isPageRow(row: ThreadRow | undefined): row is ThreadRow {
  return row?.kind === "leaf" && row.leaf.content.kind === "media" && row.leaf.content.mediaKind === "html";
}

function measureLastRow(list: FlashListRef<ThreadRow> | null, index: number): void {
  const isMeasured = list?.getLayout(index)?.isHeightMeasured ?? false;
  if (!isMeasured) void list?.scrollToIndex({ index, animated: false, viewPosition: 1 });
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
  const { threadScroller, listeners, settle, isAtLatest } = scroll;
  const [firstShown] = useState(rows.length - 1);
  const [isPlaced, setIsPlaced] = useState(false);
  const [livePreviews] = useState(() => new LivePreviews());

  useLayoutEffect(() => settle(), [settle, isLoadingLatest, isLoadingOlder]);

  const wasLoadingLatest = useRef(isLoadingLatest);
  useLayoutEffect(() => {
    const hasArrived = wasLoadingLatest.current && !isLoadingLatest;
    wasLoadingLatest.current = isLoadingLatest;
    if (hasArrived && isAtLatest) measureLastRow(ref.current, rows.length - 1);
  }, [ref, rows, isLoadingLatest, isAtLatest]);

  const renderRow = ({ item }: ListRenderItemInfo<ThreadRow>) => (
    <ThreadRowView row={item} isHighlighted={item.itemId === highlightedId} actions={actions} />
  );

  return (
    <ThreadScrollerContext value={threadScroller}>
      <LivePreviewsContext value={livePreviews}>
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
          viewabilityConfig={VIEWABILITY}
          onViewableItemsChanged={({ viewableItems }) =>
            livePreviews.showing(viewableItems.map(({ item }) => item).filter(isPageRow).map(rowKey))
          }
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
      </LivePreviewsContext>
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
