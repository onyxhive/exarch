import { use, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AwakeContext } from "@/hive/AwakeContext";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { hideUndoNotice, useUndoNotice } from "@/hive/useChatDone";
import { useNotices } from "@/hive/useNotices";
import { useOfflineMachines } from "@/hive/useOfflineMachines";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { FIXED_ROWS } from "@/ui/home/layout";
import { SectionHeading, SkeletonRows } from "@/ui/home/SectionRows";
import { useMovingRows } from "@/ui/home/useMovingRows";
import { NoticeRow } from "@/ui/notices/NoticeRow";
import { noticeRows, noticesIn, placeOfNotice, withNewKeys, type NoticeListRow } from "@/ui/notices/noticeRows";
import { useHeldRows } from "@/ui/notices/useHeldRows";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { space } from "@/ui/theme";
import { UndoBar } from "@/ui/UndoBar";
import { useNow } from "@/ui/useNow";

const NOTHING_NEW: ReadonlySet<string> = new Set();
const ROOM_FOR_UNDO = 80;

const keyOf = (row: NoticeListRow) => row.key;
const typeOf = (row: NoticeListRow) => row.kind;

function offlineLine(machines: readonly SavedHive[]): string | undefined {
  if (machines.length === 0) return undefined;
  return machines.length === 1 ? `${machines[0].name} is offline` : `${machines.length} machines are offline`;
}

function Notifications() {
  const insets = useSafeAreaInsets();
  const isAwake = use(AwakeContext);
  const hives = useSavedHives();
  const offline = useOfflineMachines();
  const { notices, isLoading, markListedSeen } = useNotices();
  const undoNotice = useUndoNotice();
  const now = useNow();
  const [newKeys, setNewKeys] = useState(NOTHING_NEW);
  const list = useRef<FlashListRef<NoticeListRow>>(null);
  const moveRows = useMovingRows(list);
  const knownKeys = withNewKeys(newKeys, notices);
  if (knownKeys !== newKeys) setNewKeys(knownKeys);
  const { rows, release, touches } = useHeldRows(noticeRows(notices, knownKeys));
  const hasSeveralMachines = hives.length > 1;
  const isUnreachable = offline.length === hives.length;

  const listedRows = useRef<readonly NoticeListRow[]>([]);

  useEffect(() => {
    if (isAwake) listedRows.current = rows;
  }, [isAwake, rows]);

  useEffect(() => () => markListedSeen(noticesIn(listedRows.current)), [markListedSeen]);

  useEffect(() => {
    if (!isAwake) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") markListedSeen(noticesIn(listedRows.current));
    });
    return () => subscription.remove();
  }, [isAwake, markListedSeen]);

  function clear() {
    release();
    moveRows();
  }

  function renderRow({ item, index }: { item: NoticeListRow; index: number }) {
    if (item.kind === "heading") return <SectionHeading title={item.title} isFirst={index === 0} onSkip={null} />;
    return (
      <NoticeRow
        notice={item.notice}
        place={placeOfNotice(item.notice, hasSeveralMachines)}
        now={now}
        onClear={clear}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Notifications" subtitle={offlineLine(offline)} />
      {rows.length > 0 && (
        <FlashList
          ref={list}
          data={rows}
          renderItem={renderRow}
          extraData={renderRow}
          keyExtractor={keyOf}
          getItemType={typeOf}
          maintainVisibleContentPosition={FIXED_ROWS}
          contentContainerStyle={{ paddingTop: space.sm, paddingBottom: insets.bottom + ROOM_FOR_UNDO }}
          showsVerticalScrollIndicator={false}
          {...touches}
        />
      )}
      {rows.length === 0 && isLoading && <SkeletonRows label="Loading notifications" />}
      {rows.length === 0 && !isLoading && !isUnreachable && <HomeEmpty title="You're all caught up" />}
      {rows.length === 0 && !isLoading && isUnreachable && (
        <HomeEmpty title="No saved notifications" detail="They show when a machine is back." />
      )}
      <UndoBar notice={undoNotice} bottom={Math.max(insets.bottom, space.md)} onHide={hideUndoNotice} />
    </View>
  );
}

export default function NotificationsScreen() {
  return (
    <AwakeContext value={useIsFocused()}>
      <Notifications />
    </AwakeContext>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
