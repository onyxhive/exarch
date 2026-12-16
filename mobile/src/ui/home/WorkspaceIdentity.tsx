import { StyleSheet, Text, View } from "react-native";
import type { Workspace } from "@desktop/types";
import type { HiveStatus } from "@/hive/client";
import { Icon } from "@/ui/Icon";
import { useMenu } from "@/ui/Menu";
import { PressableScale } from "@/ui/PressableScale";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, space, TOUCH_TARGET, type } from "@/ui/theme";
import { MACHINE_STATUS_LABEL, StatusDot } from "./StatusDot";

interface WorkspaceIdentityProps {
  workspace: Workspace;
  machine: string;
  status: HiveStatus;
  isSavingLogo: boolean;
  onRename: () => void;
  onPickLogo: () => void;
  onRemoveLogo: () => void;
}

const BADGE_SIZE = 28;
const BADGE_ICON_SIZE = 16;
const BADGE_OUTSET = -5;
const BADGE_RING = 3;
const PENCIL_SIZE = 18;

export function WorkspaceIdentity({
  workspace,
  machine,
  status,
  isSavingLogo,
  onRename,
  onPickLogo,
  onRemoveLogo,
}: WorkspaceIdentityProps) {
  const isOnline = status === "online";
  const hasLogo = workspace.logo !== null;
  const menu = useMenu([
    { label: "Change logo", icon: "image", onPress: onPickLogo },
    { label: "Remove logo", icon: "trash", isDestructive: true, onPress: onRemoveLogo },
  ]);

  return (
    <View style={styles.identity}>
      <PressableScale
        ref={menu.anchor}
        disabled={!isOnline || isSavingLogo}
        onPress={hasLogo ? menu.open : onPickLogo}
        accessibilityLabel={hasLogo ? "Logo" : "Add logo"}
        accessibilityHint={hasLogo ? "Changes or removes the logo" : "Picks a photo"}
        accessibilityState={{ disabled: !isOnline, busy: isSavingLogo }}
      >
        <View style={isSavingLogo && styles.saving}>
          <WorkspaceMark workspace={workspace} size="large" />
        </View>
        {isOnline && (
          <View style={styles.badge}>
            <Icon name="image" size={BADGE_ICON_SIZE} color={colors.bright} />
          </View>
        )}
      </PressableScale>
      <View style={styles.text}>
        <PressableScale
          style={styles.nameRow}
          disabled={!isOnline}
          onPress={onRename}
          accessibilityRole={isOnline ? "button" : "header"}
          accessibilityLabel={workspace.name}
          accessibilityHint={isOnline ? "Renames the workspace" : undefined}
        >
          <Text style={styles.name} numberOfLines={3}>
            {workspace.name}
          </Text>
          {isOnline && <Icon name="pencil" size={PENCIL_SIZE} color={colors.soft} />}
        </PressableScale>
        <View style={styles.machine}>
          <StatusDot isOnline={isOnline} />
          <Text style={styles.machineName} numberOfLines={1}>
            {isOnline || status === "connecting" ? machine : `${machine} · ${MACHINE_STATUS_LABEL[status]}`}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.page,
    paddingTop: space.md,
    paddingBottom: space.xl,
    paddingHorizontal: 22,
  },
  saving: { opacity: 0.5 },
  badge: {
    position: "absolute",
    right: BADGE_OUTSET,
    bottom: BADGE_OUTSET,
    width: BADGE_SIZE + BADGE_RING * 2,
    height: BADGE_SIZE + BADGE_RING * 2,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: BADGE_RING,
    borderColor: colors.background,
    backgroundColor: colors.float,
  },
  text: { flex: 1 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: space.gutter,
    minHeight: TOUCH_TARGET,
    transformOrigin: "left center",
  },
  name: { flexShrink: 1, ...type.pageTitle, color: colors.bright },
  machine: { flexDirection: "row", alignItems: "center", gap: 7 },
  machineName: { flexShrink: 1, ...type.body, color: colors.soft },
});
