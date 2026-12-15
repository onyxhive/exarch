import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { AccessibilityInfo, LayoutAnimation, StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useIsFocused } from "expo-router";
import { useReducedMotion } from "react-native-reanimated";
import { displayTitle } from "@desktop/tasks";
import type { Chat, Project } from "@desktop/types";
import { ACTIVE_SECTION_IDS, FINISHED_SECTION_IDS, sectionCount, type Scope, type SectionId } from "@/hive/board";
import type { HiveClient } from "@/hive/client";
import { useHiveStatus } from "@/hive/connections";
import { homeSections, isBlocked, StableHomeRows, type HomeRow, type HomeSection } from "@/hive/homeSections";
import { useSessionBoard } from "@/hive/sessionBoard";
import { useReadyChats } from "@/hive/useReadyChats";
import { useChatDone } from "@/hive/useChatDone";
import { isAnswered, useQuickAnswers } from "@/hive/useQuickAnswers";
import { ActionSheet } from "@/ui/ActionSheet";
import { useNow } from "@/ui/useNow";
import { motion, space } from "@/ui/theme";
import { AwakeContext } from "@/hive/AwakeContext";
import { ChatRow, doneChangeOf } from "./ChatRow";
import { FilterRow } from "./FilterRow";
import { HomeEmpty } from "./HomeEmpty";
import { HomeNotice, type Notice } from "./HomeNotice";
import { useDockLayout } from "./layout";
import { openChat } from "./links";
import { ListFade } from "./ListFade";
import { RequestCard } from "./RequestCard";
import type { RequestActions } from "./requestActions";
import { RequestStack } from "./RequestStack";
import { SectionHeading, ShowAllRow, SkeletonRows, UnreachableRow } from "./SectionRows";
import { useHomeView } from "./useHomeView";

interface WorkspaceBoardProps {
  connectionId: string;
  client: HiveClient;
  hiveId: string;
  workspaceId: string;
  projects: readonly Project[] | null;
  notice: Notice | null;
  onAddProject: () => void;
}

interface RowMenu {
  readonly chat: Chat;
  readonly isOpen: boolean;
}

const NEAR_END = 0.6;
const FIXED_ROWS = { disabled: true };
const ROWS_MOVING_UP = {
  duration: motion.durations.reorder,
  update: { type: LayoutAnimation.Types.easeInEaseOut },
};

const keyOf = (row: HomeRow) => row.key;

function typeOf(row: HomeRow): string {
  return row.kind === "chat" && row.chat.state === "running" ? "running" : row.kind;
}

function withoutAnswered(section: HomeSection, answered: ReadonlyMap<string, number>): HomeSection {
  const chats = section.chats.filter((chat) => !isAnswered(answered, chat));
  return { ...section, chats, count: section.count - (section.chats.length - chats.length) };
}

export function WorkspaceBoard({
  connectionId,
  client,
  hiveId,
  workspaceId,
  projects,
  notice,
  onAddProject,
}: WorkspaceBoardProps) {
  const [scope] = useState<Scope>({ workspaceId, projectId: null });
  const isOnline = useHiveStatus(client) === "online";
  const { board, fetchingSections, error, toggleSection, loadMore } = useSessionBoard(connectionId, client, scope);
  const { markDone, reopen } = useChatDone(client);
  const { answered, decide, answer, error: answerError, dismissError } = useQuickAnswers(client);
  const { view, skipCount, toggleFilter, showAll, skip, toggleRequest } = useHomeView(`${connectionId}/${workspaceId}`);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [stableRows] = useState(() => new StableHomeRows());
  const list = useRef<FlashListRef<HomeRow>>(null);
  const offset = useRef(0);
  const offsets = useRef(new Map<SectionId | null, number>());
  const isReduced = useReducedMotion();
  const isFocused = useIsFocused();
  const now = useNow();
  const { clearance, listPadding } = useDockLayout();

  const sections = homeSections(board)
    .map((section) => withoutAnswered(section, answered))
    .filter((section) => section.count > 0 || section.chats.length > 0);
  const filter = sections.some((section) => section.id === view.filter) ? view.filter : null;
  const rows = stableRows.rowsFor(sections, { ...view, filter });
  const projectNames = new Map(projects?.map((project) => [project.id, project.name]));
  const hasRequests = sections.some((section) => section.chats.some(isBlocked));
  const isLoaded = ACTIVE_SECTION_IDS.every((id) => board.sections[id].isLoaded);
  const unread = FINISHED_SECTION_IDS.filter((id) => sectionCount(board, id) > 0 && !board.sections[id].isExpanded);
  const unreadKey = isOnline ? unread.join() : "";

  const openUnread = useEffectEvent(() => unread.forEach(toggleSection));
  useEffect(() => {
    if (unreadKey) openUnread();
  }, [unreadKey]);

  const moveRows = useCallback(() => {
    if (isReduced) return;
    list.current?.prepareForLayoutAnimationRender();
    LayoutAnimation.configureNext(ROWS_MOVING_UP);
  }, [isReduced]);

  const warm = useReadyChats({ client, rows, isWatching: isFocused });
  const open = useCallback((chat: Chat) => openChat(hiveId, chat), [hiveId]);

  const changeDone = useCallback(
    (chat: Chat) => {
      moveRows();
      if (doneChangeOf(chat).isDone) markDone(chat);
      else reopen(chat);
    },
    [moveRows, markDone, reopen],
  );

  const openMenu = useCallback((chat: Chat) => setMenu({ chat, isOpen: true }), []);

  const requestActions: RequestActions = {
    onOpen: open,
    onDecide: (chat, requestId, decision) => {
      moveRows();
      decide(chat, requestId, decision);
      AccessibilityInfo.announceForAccessibility(decision === "deny" ? "Declined" : "Allowed");
    },
    onAnswer: (chat, requestId, answers) => {
      moveRows();
      answer(chat, requestId, answers);
      AccessibilityInfo.announceForAccessibility("Answer sent");
    },
  };

  function pickFilter(id: SectionId) {
    const next = filter === id ? null : id;
    offsets.current.set(filter, offset.current);
    toggleFilter(id);
    requestAnimationFrame(() =>
      list.current?.scrollToOffset({ offset: next === null ? (offsets.current.get(null) ?? 0) : 0, animated: false }),
    );
  }

  function loadNextPage() {
    const lastSection = filter === null ? sections.at(-1) : sections.find((section) => section.id === filter);
    if (!lastSection?.hasMore || (filter === null && !view.shownInFull.has(lastSection.id))) return;
    loadMore(lastSection.id);
  }

  function renderRow({ item, index }: { item: HomeRow; index: number }) {
    switch (item.kind) {
      case "heading":
        return (
          <SectionHeading
            title={item.title}
            isFirst={index === 0}
            onSkip={item.skippable && (() => item.skippable && skip(item.skippable))}
          />
        );
      case "requests":
        return (
          <RequestStack
            chats={item.chats}
            client={client}
            projectNames={projectNames}
            now={now}
            isOnline={isOnline}
            skipCount={skipCount}
            onSkip={skip}
            {...requestActions}
          />
        );
      case "request":
        return (
          <RequestCard
            chat={item.chat}
            client={client}
            project={projectNames.get(item.chat.projectId) ?? ""}
            now={now}
            isOnline={isOnline}
            isOpen={item.isOpen}
            onToggle={(chat) => {
              moveRows();
              toggleRequest(chat, item.isOpen);
            }}
            {...requestActions}
          />
        );
      case "gap":
        return <View style={styles.gap} />;
      case "chat":
        return (
          <ChatRow
            chat={item.chat}
            project={projectNames.get(item.chat.projectId) ?? ""}
            now={now}
            canChange={isOnline}
            onTouch={warm}
            onOpen={open}
            onChange={changeDone}
            onMenu={openMenu}
          />
        );
      case "more":
        return <ShowAllRow title={item.title} count={item.count} onPress={() => showAll(item.sectionId)} />;
      case "pending":
        return isOnline ? <SkeletonRows label={`Loading ${item.title}`} /> : <UnreachableRow />;
    }
  }

  const problem: Notice | null = answerError
    ? { title: "Not sent", detail: answerError, action: { label: "OK", onPress: dismissError } }
    : error && isOnline
      ? { title: "Some chats did not load", detail: error, action: null }
      : null;
  const shownNotice = notice ?? problem;
  const isEmpty = rows.length === 0;
  const hasNoProjects = projects?.length === 0;
  const isFetchingMore = filter !== null && fetchingSections.has(filter);

  return (
    <AwakeContext value={isFocused}>
      <FilterRow sections={sections} filter={filter} hasRequests={hasRequests} onFilter={pickFilter} />
      {shownNotice && <HomeNotice notice={shownNotice} />}
      <View style={styles.body}>
        {isEmpty && hasNoProjects && (
          <HomeEmpty title="Add a project to start" action={{ label: "Add project", onPress: onAddProject }} />
        )}
        {isEmpty && !hasNoProjects && isLoaded && <HomeEmpty title="No chats yet" />}
        {isEmpty && !hasNoProjects && !isLoaded && (isOnline || !notice) && (
          <View style={styles.loading}>
            <SkeletonRows label="Loading chats" />
          </View>
        )}
        {isEmpty && !hasNoProjects && !isLoaded && !isOnline && notice && (
          <HomeEmpty title="No saved chats here" detail="They show up when the machine is back online." />
        )}
        {!isEmpty && (
          <FlashList
            ref={list}
            data={rows}
            renderItem={renderRow}
            extraData={renderRow}
            keyExtractor={keyOf}
            getItemType={typeOf}
            maintainVisibleContentPosition={FIXED_ROWS}
            contentContainerStyle={{ paddingTop: space.md, paddingBottom: listPadding }}
            showsVerticalScrollIndicator={false}
            onEndReached={loadNextPage}
            onEndReachedThreshold={NEAR_END}
            ListFooterComponent={isFetchingMore ? <SkeletonRows label="Loading more chats" /> : null}
            onScroll={(event) => {
              offset.current = event.nativeEvent.contentOffset.y;
            }}
          />
        )}
        {!isEmpty && <ListFade clearance={clearance} />}
      </View>
      <ActionSheet
        title={menu ? displayTitle(menu.chat.title) : undefined}
        isOpen={menu?.isOpen ?? false}
        onClose={() => setMenu((current) => current && { ...current, isOpen: false })}
        actions={
          menu
            ? [
                {
                  label: doneChangeOf(menu.chat).label,
                  icon: doneChangeOf(menu.chat).icon,
                  onPress: () => changeDone(menu.chat),
                },
              ]
            : []
        }
      />
    </AwakeContext>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  loading: { paddingTop: space.xl },
  gap: { height: space.sm },
});
