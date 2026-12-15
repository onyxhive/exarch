import { useRef, useState, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { router, useLocalSearchParams } from "expo-router";
import Animated, { FadeIn, Keyframe } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Workspace } from "@desktop/types";
import { useHiveAction, type HiveConnection } from "@/hive/connections";
import { folderCrumbs, folderName, parentFolder } from "@/hive/folderCrumbs";
import { useFolderListing, type Folder } from "@/hive/folders";
import { useWorkspaces } from "@/hive/sessionBoard";
import { useHomeFolder } from "@/hive/useHomeFolder";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { HiveGate } from "@/ui/HiveGate";
import { CardButton } from "@/ui/home/CardButton";
import { HomeEmpty } from "@/ui/home/HomeEmpty";
import { HomeNotice, type Notice } from "@/ui/home/HomeNotice";
import { SkeletonRows } from "@/ui/home/SectionRows";
import { Icon } from "@/ui/Icon";
import { easings } from "@/ui/motion";
import { PressableScale } from "@/ui/PressableScale";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { colors, fonts, space, TOUCH_TARGET, type } from "@/ui/theme";

interface FolderRowProps {
  folder: Folder;
  isAdded: boolean;
  onOpen: () => void;
}

const FOLDER_ICON_SIZE = 23;
const CHEVRON_SIZE = 20;
const SLIDE = 24;
const SLIDE_MS = 220;
const ROOT = "/";
const SKELETON_DELAY_MS = 200;
const appearingLate = FadeIn.delay(SKELETON_DELAY_MS);

function slideFrom(offset: number) {
  return new Keyframe({
    from: { opacity: 0, transform: [{ translateX: offset }] },
    to: { opacity: 1, transform: [{ translateX: 0 }], easing: easings.out },
  }).duration(SLIDE_MS);
}

const slidingIn = slideFrom(SLIDE);
const slidingOut = slideFrom(-SLIDE);

function FolderRow({ folder, isAdded, onOpen }: FolderRowProps) {
  return (
    <PressableScale
      style={styles.row}
      pressedColor={colors.raised}
      pressedScale={1}
      onPress={onOpen}
      accessibilityLabel={isAdded ? `${folder.name}, already added` : folder.name}
      accessibilityHint="Opens the folder"
    >
      <Icon name="folder" size={FOLDER_ICON_SIZE} color={colors.dim} />
      <Text style={[styles.rowName, isAdded && styles.addedName]} numberOfLines={1}>
        {folder.name}
      </Text>
      {isAdded && <Text style={styles.added}>Added</Text>}
      <Icon name="chevronRight" size={CHEVRON_SIZE} color={colors.dim} />
    </PressableScale>
  );
}

function startFolder(workspace: Workspace | undefined): string | null {
  const last = workspace?.projects.at(-1);
  return last ? parentFolder(last.path) : null;
}

function FolderPicker({ hive, client, connectionId }: HiveConnection) {
  const { workspaceId, from } = useLocalSearchParams<{ workspaceId: string; from?: string }>();
  const insets = useSafeAreaInsets();
  const status = useSettledStatus(client);
  const { workspaces } = useWorkspaces(connectionId, client);
  const workspace = workspaces?.find((candidate) => candidate.id === workspaceId);
  const home = useHomeFolder(client);
  const crumbRow = useRef<ComponentRef<typeof ScrollView>>(null);
  const [path, setPath] = useState(() => startFolder(workspace));
  const [isGoingDeeper, setIsGoingDeeper] = useState(true);
  const { listing, isLoading, error } = useFolderListing(client, path);
  const adding = useHiveAction();
  const shownPath = path ?? listing?.path ?? home;
  const added = new Set(workspace?.projects.map((project) => project.path));
  const folders = isLoading ? [] : (listing?.folders ?? []);
  const isTooWide = shownPath === null || shownPath === home || shownPath === ROOT;
  const isAlreadyAdded = shownPath !== null && added.has(shownPath);
  const canAdd = status === "online" && !isTooWide && !isAlreadyAdded && !isLoading && !error && !adding.isBusy;

  function openFolder(next: string) {
    setIsGoingDeeper(next.length > (shownPath?.length ?? 0));
    setPath(next);
  }

  function addFolder() {
    if (!shownPath) return;
    void adding.run(async () => {
      await client.call("add_project_path", { workspaceId, path: shownPath });
      if (from === "workspace") {
        router.dismissTo({
          pathname: "/[hiveId]/workspaces/[workspaceId]",
          params: { hiveId: hive.id, workspaceId, fresh: shownPath },
        });
        return;
      }
      router.replace({
        pathname: "/[hiveId]/workspaces/[workspaceId]",
        params: { hiveId: hive.id, workspaceId, fresh: shownPath },
      });
    });
  }

  function actionLabel(): string {
    if (adding.isBusy) return "Adding";
    if (isTooWide) return "Choose a folder";
    return isAlreadyAdded ? "Already added" : `Add ${folderName(shownPath)}`;
  }

  function noticeOf(): Notice | null {
    if (status !== "online" && status !== "connecting") {
      return { title: `${hive.name} is offline`, detail: "Folders show when it is back", action: null };
    }
    if (adding.error) {
      return { title: "Not added", detail: adding.error, action: { label: "OK", onPress: adding.clearError } };
    }
    if (error) {
      const goHome = home && shownPath !== home ? { label: "Go home", onPress: () => openFolder(home) } : null;
      return { title: "This folder did not open", detail: error, action: goHome };
    }
    return null;
  }

  const notice = noticeOf();

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Add project" subtitle={workspace ? `${workspace.name} on ${hive.name}` : hive.name} />
      {notice && <HomeNotice notice={notice} />}
      <ScrollView
        ref={crumbRow}
        horizontal
        style={styles.crumbs}
        contentContainerStyle={styles.crumbsContent}
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={() => crumbRow.current?.scrollToEnd({ animated: false })}
        accessibilityLabel="Folder path"
      >
        {shownPath !== null &&
          folderCrumbs(shownPath, home).map((crumb, index, crumbs) => {
            const isLast = index === crumbs.length - 1;
            return (
              <PressableScale
                key={crumb.path}
                style={styles.crumb}
                pressedColor={colors.raised}
                disabled={isLast}
                onPress={() => openFolder(crumb.path)}
                accessibilityLabel={crumb.path === home ? "Home folder" : crumb.label}
                accessibilityState={{ selected: isLast }}
              >
                <Text style={[styles.crumbLabel, isLast && styles.currentCrumb]}>
                  {index > (crumbs[0].label === ROOT ? 1 : 0) ? `/ ${crumb.label}` : crumb.label}
                </Text>
              </PressableScale>
            );
          })}
      </ScrollView>
      <Animated.View
        key={path}
        style={styles.list}
        entering={isGoingDeeper ? slidingIn : slidingOut}
      >
        {isLoading && status === "online" && (
          <Animated.View entering={appearingLate}>
            <SkeletonRows label="Loading folders" />
          </Animated.View>
        )}
        {!isLoading && listing && !error && folders.length === 0 && <HomeEmpty title="No folders here" />}
        {folders.length > 0 && !error && (
          <FlashList
            data={folders}
            extraData={workspace}
            keyExtractor={(folder) => folder.path}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => (
              <FolderRow folder={item} isAdded={added.has(item.path)} onOpen={() => openFolder(item.path)} />
            )}
          />
        )}
      </Animated.View>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) + space.sm }]}>
        <CardButton label={actionLabel()} isMain isDisabled={!canAdd} onPress={addFolder} />
      </View>
    </View>
  );
}

export default function FolderPickerScreen() {
  return <HiveGate render={(connection) => <FolderPicker {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  crumbs: { flexGrow: 0, flexShrink: 0 },
  crumbsContent: { gap: 2, paddingLeft: 14, paddingRight: space.gutter, paddingBottom: space.xs },
  crumb: {
    minWidth: TOUCH_TARGET - 8,
    minHeight: TOUCH_TARGET - 4,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: space.md,
  },
  crumbLabel: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 20, color: colors.soft },
  currentCrumb: { color: colors.bright },
  list: { flex: 1 },
  listContent: { paddingHorizontal: space.md, paddingBottom: space.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    minHeight: 54,
    paddingLeft: space.md,
    paddingRight: 14,
    borderRadius: 18,
  },
  rowName: { flex: 1, ...type.rowTitle, color: colors.text, fontWeight: "500" },
  addedName: { color: colors.dim },
  added: { ...type.label, color: colors.dim },
  footer: {
    paddingTop: space.gutter,
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
