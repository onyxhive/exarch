import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { MIN_MACHINES } from "@/hive/fanOut";
import { useSavedHives } from "@/hive/savedHives";
import { ActionSheet, type MenuAction } from "@/ui/ActionSheet";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, shadows, space, TOUCH_TARGET, type } from "@/ui/theme";
import { CHROME_FONT_SCALE, DOCK_HEIGHT, useDockLayout } from "./layout";
import { openNewChat, openNewSchedule } from "./links";

interface NewChatDockProps {
  hiveId: string;
  workspaceId: string;
}

const PLUS_SIZE = 24;
const MIC_SIZE = 23;
const BUTTON_PRESSED_SCALE = 0.94;

export function NewChatDock({ hiveId, workspaceId }: NewChatDockProps) {
  const { bottom } = useDockLayout();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const hasSeveralMachines = useSavedHives().length >= MIN_MACHINES;
  const actions: readonly MenuAction[] = [
    { label: "Use a preset", icon: "bookmark", onPress: () => openNewChat(hiveId, { workspaceId, start: "preset" }) },
    { label: "Run on a schedule", icon: "clock", onPress: () => openNewSchedule(hiveId) },
    ...(hasSeveralMachines
      ? [{ label: "Run on several machines", icon: "stack", onPress: () => router.push("/runs/new") } as const]
      : []),
  ];

  return (
    <View style={[styles.dock, { bottom }]}>
      <PressableScale
        style={styles.button}
        pressedColor={colors.floatPressed}
        pressedScale={BUTTON_PRESSED_SCALE}
        onPress={() => setIsMenuOpen(true)}
        accessibilityLabel="More ways to start"
      >
        <Icon name="plus" size={PLUS_SIZE} color={colors.bright} />
      </PressableScale>
      <PressableScale style={styles.field} onPress={() => openNewChat(hiveId, { workspaceId })} accessibilityLabel="New chat">
        <Text style={styles.placeholder} numberOfLines={1} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          New chat
        </Text>
      </PressableScale>
      <PressableScale
        style={styles.button}
        color={colors.bright}
        pressedColor={colors.brightPressed}
        pressedScale={BUTTON_PRESSED_SCALE}
        onPress={() => openNewChat(hiveId, { workspaceId, start: "voice" })}
        accessibilityLabel="New chat by voice"
      >
        <Icon name="mic" size={MIC_SIZE} color={colors.ink} />
      </PressableScale>
      <ActionSheet isKeptReady isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)} actions={actions} />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: "absolute",
    left: space.gutter,
    right: space.gutter,
    flexDirection: "row",
    alignItems: "center",
    height: DOCK_HEIGHT,
    padding: 7,
    borderRadius: radii.dock,
    backgroundColor: colors.float,
    boxShadow: shadows.floating,
  },
  button: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  field: { flex: 1, height: TOUCH_TARGET, justifyContent: "center", paddingHorizontal: space.xs },
  placeholder: { ...type.action, color: colors.soft },
});
