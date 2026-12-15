import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HiveStatus } from "@/hive/client";
import { lightHaptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, motion, space, type } from "@/ui/theme";
import { ButtonGroup } from "./ButtonGroup";
import { CHROME_FONT_SCALE } from "./layout";
import { MACHINE_STATUS_LABEL, StatusDot } from "./StatusDot";

interface HomeHeaderProps {
  machine: string;
  status: HiveStatus;
  title: string;
  onSwitch: () => void;
  onSearch: () => void;
  onAddProject: (() => void) | null;
}

const CHEVRON_SIZE = 24;
const CHEVRON_STROKE = 2.2;
const PRESSED_SCALE = 0.98;
const appearing = FadeIn.duration(motion.durations.settle);

export function HomeHeader({ machine, status, title, onSwitch, onSearch, onAddProject }: HomeHeaderProps) {
  const insets = useSafeAreaInsets();
  const isOnline = status === "online";
  const machineLine = isOnline || status === "connecting" ? machine : `${machine} · ${MACHINE_STATUS_LABEL[status]}`;

  function openSwitcher() {
    lightHaptic();
    onSwitch();
  }

  return (
    <View style={[styles.header, { paddingTop: insets.top + space.gutter }]}>
      <PressableScale
        style={styles.where}
        pressedScale={PRESSED_SCALE}
        onPress={openSwitcher}
        accessibilityLabel={`${title} on ${machine}, ${MACHINE_STATUS_LABEL[status]}`}
        accessibilityHint="Opens usage, machines and workspaces"
      >
        <Animated.View key={`${machine}/${title}`} entering={appearing} style={styles.names}>
          <View style={styles.machine}>
            <StatusDot isOnline={isOnline} />
            <Text style={styles.machineName} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              {machineLine}
            </Text>
          </View>
          <View style={styles.workspace}>
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              {title}
            </Text>
            <View style={styles.chevron}>
              <Icon name="chevronDown" size={CHEVRON_SIZE} strokeWidth={CHEVRON_STROKE} color={colors.soft} />
            </View>
          </View>
        </Animated.View>
      </PressableScale>
      <ButtonGroup
        buttons={[
          { icon: "search", label: "Search chats", onPress: onSearch },
          ...(onAddProject ? [{ icon: "plus", label: "Add project", onPress: onAddProject } as const] : []),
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
  where: { flex: 1, alignItems: "flex-start" },
  names: { maxWidth: "100%" },
  machine: { flexDirection: "row", alignItems: "center", gap: 7 },
  machineName: { flexShrink: 1, ...type.label, lineHeight: 18, color: colors.soft },
  workspace: { flexDirection: "row", alignItems: "center", gap: 5 },
  title: { flexShrink: 1, ...type.workspaceTitle, color: colors.bright },
  chevron: { marginTop: 5 },
});
