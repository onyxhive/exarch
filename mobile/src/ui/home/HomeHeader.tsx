import { StyleSheet, Text, View, type AccessibilityActionEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HiveStatus } from "@/hive/client";
import { useHasNewNotices } from "@/hive/useNotices";
import { lightHaptic, longPressHaptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/PressableScale";
import { colors, space, type } from "@/ui/theme";
import { ButtonGroup } from "./ButtonGroup";
import { CHROME_FONT_SCALE } from "./layout";
import { openNotifications } from "./links";
import { NameWheel } from "./NameWheel";
import { MACHINE_STATUS_LABEL, StatusDot } from "./StatusDot";
import { useNameWheel, type WheelName } from "./useNameWheel";

interface HomeHeaderProps {
  machine: string;
  status: HiveStatus;
  workspaces: readonly WheelName[];
  shownId: string | null;
  swipedToId: string | null;
  onSwitch: () => void;
  onSwipe: (workspaceId: string) => void;
  onManage: (workspaceId: string) => void;
  onSearch: () => void;
}

const PRESSED_SCALE = 0.96;
const PRESS_DELAY_MS = 60;
const NEXT_ACTION = "next";
const PREVIOUS_ACTION = "previous";
const MANAGE_ACTION = "manage";

export function HomeHeader({
  machine,
  status,
  workspaces,
  shownId,
  swipedToId,
  onSwitch,
  onSwipe,
  onManage,
  onSearch,
}: HomeHeaderProps) {
  const insets = useSafeAreaInsets();
  const hasNew = useHasNewNotices();
  const isOnline = status === "online";
  const machineLine = isOnline || status === "connecting" ? machine : `${machine} · ${MACHINE_STATUS_LABEL[status]}`;
  const shown = workspaces.find(({ id }) => id === shownId);
  const names = shown ? workspaces : [{ id: machine, name: machine }];
  const { swipe, turn, position, presence, rowHeight, previous, next } = useNameWheel({
    names,
    shownId,
    swipedToId,
    onSwipe,
  });

  function openSwitcher() {
    lightHaptic();
    onSwitch();
  }

  function manage() {
    if (!shown) return;
    longPressHaptic();
    onManage(shown.id);
  }

  function act({ nativeEvent }: AccessibilityActionEvent) {
    if (nativeEvent.actionName === NEXT_ACTION) turn(1);
    if (nativeEvent.actionName === PREVIOUS_ACTION) turn(-1);
    if (nativeEvent.actionName === MANAGE_ACTION) manage();
  }

  return (
    <View style={[styles.header, { paddingTop: insets.top + space.gutter }]}>
      <GestureDetector gesture={swipe}>
        <View style={styles.where}>
          <PressableScale
            style={styles.names}
            pressedScale={PRESSED_SCALE}
            unstable_pressDelay={PRESS_DELAY_MS}
            onPress={openSwitcher}
            onLongPress={shown && manage}
            accessibilityLabel={`${shown?.name ?? machine} on ${machine}, ${MACHINE_STATUS_LABEL[status]}`}
            accessibilityHint="Opens usage, machines and workspaces"
            accessibilityActions={[
              ...(shown ? [{ name: MANAGE_ACTION, label: "Open workspace settings" }] : []),
              ...(next ? [{ name: NEXT_ACTION, label: `Next workspace, ${next.name}` }] : []),
              ...(previous ? [{ name: PREVIOUS_ACTION, label: `Previous workspace, ${previous.name}` }] : []),
            ]}
            onAccessibilityAction={act}
          >
            <View style={styles.machine}>
              <StatusDot isOnline={isOnline} />
              <Text style={styles.machineName} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
                {machineLine}
              </Text>
            </View>
            <NameWheel names={names} position={position} presence={presence} rowHeight={rowHeight} />
          </PressableScale>
        </View>
      </GestureDetector>
      <ButtonGroup
        buttons={[
          { icon: "search", label: "Search chats", onPress: onSearch },
          {
            icon: "bell",
            label: hasNew ? "Notifications, new" : "Notifications",
            hasDot: hasNew,
            onPress: openNotifications,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.md,
    paddingBottom: space.xs,
    paddingLeft: space.page,
    paddingRight: space.md,
  },
  where: { flex: 1 },
  names: { transformOrigin: "left center" },
  machine: { flexDirection: "row", alignItems: "center", gap: 7 },
  machineName: { flexShrink: 1, ...type.label, lineHeight: 18, color: colors.soft },
});
