import { ActivityIndicator, FlatList, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { Stack, router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EMPTY_FEED } from "@desktop/feed";
import { memo, useCallback, useEffect, useState } from "react";
import { STATUS_GROUPS, STATUS_LABEL, taskLabel } from "@desktop/status";
import { toTask } from "@desktop/tasks";
import type { Chat, Task, Workspace } from "@desktop/types";
import {
  ACTIVE_SECTION_IDS,
  FINISHED_SECTION_IDS,
  hasMorePages,
  scopeKey,
  scopeWithin,
  sectionCount,
  SECTION_IDS,
  type Board,
  type Scope,
  type SectionId,
} from "@/hive/board";
import { snippetOf, type ChatSearchHit } from "@/hive/chatSearch";
import { useChatSearch, type ChatSearchResults } from "@/hive/chatSearchHooks";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useMachineHealth } from "@/hive/machineHooks";
import { useSessionBoard, useWorkspaces } from "@/hive/sessionBoard";
import { stableTasks } from "@/hive/stableTasks";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { Dot } from "@/ui/Dot";
import { Dropdown } from "@/ui/Dropdown";
import { HeaderMenu } from "@/ui/HeaderMenu";
import { HealthCard } from "@/ui/HealthCard";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, SMALL_ICON_SIZE, space, STATUS_COLOR, STATUS_TEXT_COLOR, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

interface SessionCardProps {
  task: Task;
  projectName: string;
  snippet?: string | null;
  onOpen: (chatId: string) => void;
}

const taskOf = stableTasks((chat: Chat, now: number) => toTask(chat, EMPTY_FEED, now));

const SessionCard = memo(function SessionCard({ task, projectName, snippet, onOpen }: SessionCardProps) {
  const statusLabel = STATUS_LABEL[task.status];
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={() => onOpen(task.id)}
      accessibilityRole="button"
    >
      <View style={styles.cardTitleRow}>
        <View style={styles.dotSlot}>
          <Dot color={STATUS_COLOR[task.status]} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {task.title}
        </Text>
      </View>
      <View style={styles.metaRow}>
        <Text style={[styles.status, { color: STATUS_TEXT_COLOR[task.status] }]}>{statusLabel}</Text>
        <Text style={styles.elapsed}>{task.elapsed}</Text>
      </View>
      {projectName || task.branch ? (
        <View style={styles.metaRow}>
          {projectName ? (
            <View style={styles.metaItem}>
              <Icon name="folder" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
              <Text style={styles.metaText} numberOfLines={1}>
                {projectName}
              </Text>
            </View>
          ) : null}
          {task.branch ? (
            <View style={[styles.metaItem, styles.branch]}>
              <Icon name="branch" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
              <Text style={styles.metaText} numberOfLines={1}>
                {task.branch}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {snippet ? (
        <Text style={styles.snippet} numberOfLines={3}>
          {snippet}
        </Text>
      ) : (
        <Text style={styles.metaText} numberOfLines={1}>
          {taskLabel(task)}
        </Text>
      )}
    </Pressable>
  );
});

interface BoardSection {
  id: SectionId;
  title: string;
  count: number;
  isCollapsible: boolean;
  isExpanded: boolean;
  hasMore: boolean;
  isFetching: boolean;
  data: Task[];
}

interface SectionHeaderProps {
  section: BoardSection;
  onToggle: () => void;
}

interface ScopePickerProps {
  workspaces: Workspace[];
  scope: Scope;
  onChange: (scope: Scope) => void;
}

const ALL = "";
const END_REACHED_THRESHOLD = 0.5;

function projectNamesOf(workspaces: Workspace[] | null): Map<string, string> {
  const projects = (workspaces ?? []).flatMap((workspace) => workspace.projects);
  return new Map(projects.map((project) => [project.id, project.name]));
}

function openNewSession(hiveId: string) {
  router.push({ pathname: "/[hiveId]/new", params: { hiveId } });
}

function openWorkspaces(hiveId: string) {
  router.push({ pathname: "/[hiveId]/workspaces", params: { hiveId } });
}

function openSchedules(hiveId: string) {
  router.push({ pathname: "/[hiveId]/schedules", params: { hiveId } });
}

function openMachine(hiveId: string) {
  router.push({ pathname: "/[hiveId]/machine", params: { hiveId } });
}

function openTerminalPicker(hiveId: string) {
  router.push({ pathname: "/[hiveId]/terminal", params: { hiveId } });
}

function titleOf(id: SectionId): string {
  return STATUS_GROUPS.find((group) => group.id === id)?.title ?? id;
}

function isShown(section: BoardSection): boolean {
  return section.data.length > 0 || (section.isCollapsible && section.count > 0);
}

function boardSectionsOf(board: Board, fetching: ReadonlySet<SectionId>, now: number): BoardSection[] {
  return SECTION_IDS.map((id) => {
    const section = board.sections[id];
    const isCollapsible = FINISHED_SECTION_IDS.includes(id);
    const tasks = section.chats.map((chat) => taskOf(chat, now));
    return {
      id,
      title: titleOf(id),
      count: isCollapsible ? sectionCount(board, id) : tasks.length,
      isCollapsible,
      isExpanded: section.isExpanded,
      hasMore: hasMorePages(section),
      isFetching: fetching.has(id),
      data: section.isExpanded ? tasks : [],
    };
  }).filter(isShown);
}

function SectionHeader({ section, onToggle }: SectionHeaderProps) {
  const heading = (
    <>
      <Text style={styles.sectionTitle}>{section.title}</Text>
      <Text style={styles.sectionCount}>{section.count}</Text>
    </>
  );
  if (!section.isCollapsible) {
    return (
      <View style={styles.sectionHeader} accessibilityRole="header">
        {heading}
      </View>
    );
  }
  return (
    <Pressable
      style={({ pressed }) => [styles.sectionHeader, pressed && styles.headerPressed]}
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={`${section.title}, ${section.count}`}
      accessibilityState={{ expanded: section.isExpanded }}
    >
      {heading}
      <View style={styles.chevron}>
        <Icon
          name={section.isExpanded ? "chevronDown" : "chevronRight"}
          size={SMALL_ICON_SIZE}
          color={colors.mutedForeground}
        />
      </View>
    </Pressable>
  );
}

function ScopePicker({ workspaces, scope, onChange }: ScopePickerProps) {
  if (workspaces.length === 0) return null;
  const workspace = workspaces.find((candidate) => candidate.id === scope.workspaceId);
  const workspaceOptions = [
    { value: ALL, label: "All" },
    ...workspaces.map((candidate) => ({
      value: candidate.id,
      label: candidate.name,
      leading: <WorkspaceMark workspace={candidate} />,
    })),
  ];
  const projectOptions = [
    { value: ALL, label: "All" },
    ...(workspace?.projects ?? []).map((project) => ({ value: project.id, label: project.name })),
  ];
  return (
    <View style={styles.scopeRow}>
      <Dropdown
        look="chip"
        label="Workspace"
        value={scope.workspaceId ?? ALL}
        options={workspaceOptions}
        onChange={(id) => onChange({ workspaceId: id === ALL ? null : id, projectId: null })}
      />
      {workspace && workspace.projects.length > 0 ? (
        <Dropdown
          look="chip"
          label="Project"
          value={scope.projectId ?? ALL}
          options={projectOptions}
          onChange={(id) => onChange({ workspaceId: workspace.id, projectId: id === ALL ? null : id })}
        />
      ) : null}
    </View>
  );
}

interface SearchResultsProps {
  search: ChatSearchResults;
  projectNames: Map<string, string>;
  bottomInset: number;
  onOpenHit: (hit: ChatSearchHit) => void;
}

function SearchResults({ search, projectNames, bottomInset, onOpenHit }: SearchResultsProps) {
  const now = useNow();
  const hits = search.page?.hits ?? [];
  const openHitOf = (chatId: string) => {
    const hit = hits.find((candidate) => candidate.chat.id === chatId);
    if (hit) onOpenHit(hit);
  };
  const isFirstPageLoading = search.isLoading && hits.length === 0;
  const emptyState = isFirstPageLoading ? (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Searching" />
    </View>
  ) : search.page ? (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>No matches</Text>
      <Text style={styles.emptyBody}>Try other words from a title or a message.</Text>
    </View>
  ) : undefined;
  return (
    <FlatList
      data={hits}
      keyExtractor={(hit) => hit.chat.id}
      contentContainerStyle={[styles.list, { paddingBottom: bottomInset + space.xl }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      renderItem={({ item }) => (
        <SessionCard
          task={taskOf(item.chat, now)}
          projectName={projectNames.get(item.chat.projectId) ?? ""}
          snippet={snippetOf(item)}
          onOpen={openHitOf}
        />
      )}
      onEndReached={search.loadMore}
      onEndReachedThreshold={END_REACHED_THRESHOLD}
      ListFooterComponent={
        search.isLoading && hits.length > 0 ? (
          <ActivityIndicator style={styles.footer} color={colors.mutedForeground} accessibilityLabel="Loading more" />
        ) : undefined
      }
      ListEmptyComponent={emptyState}
    />
  );
}

function Sessions({ hive, client, connectionId }: HiveConnection) {
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { board, fetchingSections, error, isShowingSaved, changeScope, toggleSection, loadMore } = useSessionBoard(
    connectionId,
    client,
  );
  const workspaces = useWorkspaces(connectionId, client);
  const health = useMachineHealth(client);
  const reloadHealth = health.reload;
  useFocusEffect(reloadHealth);
  const [query, setQuery] = useState("");
  const search = useChatSearch(client, query, status === "online");
  const projectNames = projectNamesOf(workspaces.workspaces);
  const now = useNow();
  const sections = boardSectionsOf(board, fetchingSections, now);
  const isLoaded = ACTIVE_SECTION_IDS.every((id) => board.sections[id].isLoaded);
  const currentScopeKey = scopeKey(board.scope);
  const openSession = useCallback(
    (chatId: string) => router.push({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId } }),
    [hive.id],
  );
  const openSearchHit = useCallback(
    ({ chat, lineId }: ChatSearchHit) =>
      router.push({
        pathname: "/[hiveId]/[chatId]",
        params: lineId ? { hiveId: hive.id, chatId: chat.id, lineId } : { hiveId: hive.id, chatId: chat.id },
      }),
    [hive.id],
  );

  useEffect(() => {
    if (workspaces.workspaces) changeScope(scopeWithin(board.scope, workspaces.workspaces));
  }, [workspaces.workspaces, currentScopeKey, changeScope]);

  function loadMoreAtTheEnd() {
    const last = sections.filter((section) => section.isExpanded && section.hasMore).at(-1);
    if (last) loadMore(last.id);
  }

  const emptyState = isLoaded ? (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{board.scope.workspaceId ? "No sessions here" : "No sessions yet"}</Text>
      <Text style={styles.emptyBody}>Start one here and it shows up on the Mac too.</Text>
      <Button label="New session" tone="primary" style={styles.emptyAction} onPress={() => openNewSession(hive.id)} />
    </View>
  ) : status === "online" ? (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading sessions" />
    </View>
  ) : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: hive.name,
          headerRight: () => (
            <View style={styles.headerActions}>
              <IconButton icon="plus" label="New session" onPress={() => openNewSession(hive.id)} />
              <HeaderMenu
                title={hive.name}
                actions={[
                  { icon: "terminal", label: "Open a terminal", onPress: () => openTerminalPicker(hive.id) },
                  { icon: "clock", label: "Schedules", onPress: () => openSchedules(hive.id) },
                  { icon: "layers", label: "Workspaces", onPress: () => openWorkspaces(hive.id) },
                ]}
              />
            </View>
          ),
        }}
      />
      <Banner
        status={status}
        error={error ?? workspaces.error ?? search.error}
        isShowingSaved={isShowingSaved}
        onEditHive={() => router.push({ pathname: "/hive-form", params: { hiveId: hive.id, advanced: "open" } })}
      />
      <View style={styles.searchBar}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder="Search sessions"
          accessibilityLabel="Search sessions"
          returnKeyType="search"
          clearButtonMode="while-editing"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {search.text !== "" ? (
        <SearchResults
          search={search}
          projectNames={projectNames}
          bottomInset={insets.bottom}
          onOpenHit={openSearchHit}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(task) => task.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space.xl }]}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            <>
              <HealthCard reading={health} onPress={() => openMachine(hive.id)} />
              <ScopePicker workspaces={workspaces.workspaces ?? []} scope={board.scope} onChange={changeScope} />
            </>
          }
          renderSectionHeader={({ section }) => (
            <SectionHeader section={section} onToggle={() => toggleSection(section.id)} />
          )}
          renderSectionFooter={({ section }) =>
            section.isFetching ? (
              <ActivityIndicator
                style={styles.footer}
                color={colors.mutedForeground}
                accessibilityLabel="Loading more"
              />
            ) : section.isExpanded && section.hasMore ? (
              <Button label="Show more" style={styles.footer} onPress={() => loadMore(section.id)} />
            ) : null
          }
          renderItem={({ item }) => (
            <SessionCard task={item} projectName={projectNames.get(item.projectId) ?? ""} onOpen={openSession} />
          )}
          onEndReached={loadMoreAtTheEnd}
          onEndReachedThreshold={END_REACHED_THRESHOLD}
          ListEmptyComponent={emptyState}
        />
      )}
    </>
  );
}

export default function SessionsScreen() {
  return <HiveGate render={(connection) => <Sessions {...connection} />} />;
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", gap: space.sm, paddingTop: space.lg, paddingBottom: space.xs },
  sectionTitle: { ...type.body, color: colors.foreground, fontWeight: "600" },
  sectionCount: { ...type.label, color: colors.mutedForeground, fontVariant: ["tabular-nums"] },
  headerPressed: { opacity: 0.6 },
  chevron: { marginLeft: "auto", alignSelf: "center" },
  headerActions: { flexDirection: "row" },
  scopeRow: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingTop: space.sm },
  footer: { marginTop: space.xs },
  card: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  pressed: { backgroundColor: colors.pressed },
  cardTitleRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  dotSlot: { height: type.body.lineHeight, justifyContent: "center" },
  cardTitle: { flex: 1, ...type.body, color: colors.foreground, fontWeight: "500" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  status: { flex: 1, ...type.label, fontWeight: "500" },
  elapsed: { ...type.label, color: colors.secondaryLabel, fontVariant: ["tabular-nums"] },
  metaItem: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: space.xs },
  branch: { flexShrink: 2 },
  metaText: { flexShrink: 1, ...type.label, color: colors.secondaryLabel },
  snippet: { ...type.label, color: colors.mutedForeground },
  searchBar: { paddingHorizontal: space.lg, paddingTop: space.sm },
  empty: { flex: 1, justifyContent: "center", gap: space.sm, paddingBottom: space.xl * 3 },
  emptyTitle: { ...type.title, color: colors.foreground, fontWeight: "600" },
  emptyBody: { ...type.body, color: colors.mutedForeground },
  emptyAction: { alignSelf: "flex-start", marginTop: space.md },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
});
