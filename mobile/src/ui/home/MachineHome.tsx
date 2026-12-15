import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Keyframe } from "react-native-reanimated";
import { isRefused, type HiveStatus } from "@/hive/client";
import type { HiveConnection } from "@/hive/connections";
import { workspaceToShow, type OpenedWorkspace } from "@/hive/lastPlace";
import { useWorkspaces } from "@/hive/workspaceList";
import { hideUndoNotice, useUndoNotice } from "@/hive/useChatDone";
import { useSettledStatus } from "@/hive/useSettledStatus";
import { HiveClientContext } from "@/ui/HiveClientContext";
import { easings } from "@/ui/motion";
import { motion, space } from "@/ui/theme";
import { UndoBar } from "@/ui/UndoBar";
import { HomeEmpty } from "./HomeEmpty";
import { HomeHeader } from "./HomeHeader";
import { HomeNotice, type Notice } from "./HomeNotice";
import { useDockLayout } from "./layout";
import { openFolders, openHiveForm, openSearch } from "./links";
import { NewChatDock } from "./NewChatDock";
import { SkeletonRows } from "./SectionRows";
import { WorkspaceBoard } from "./WorkspaceBoard";

interface MachineHomeProps {
  connection: HiveConnection;
  workspaceId: string | null;
  onSwitch: () => void;
  onNewWorkspace: () => void;
}

const RISE = 10;
const arriving = new Keyframe({
  from: { opacity: 0, transform: [{ translateY: RISE }] },
  to: { opacity: 1, transform: [{ translateY: 0 }], easing: easings.out },
}).duration(motion.durations.settle);

function statusNotice(status: HiveStatus, machine: string, onSwitch: () => void, onEdit: () => void): Notice | null {
  if (isRefused(status)) {
    return {
      title: status === "unauthorized" ? "Token not accepted" : "This phone is not known",
      detail: `${machine} does not let this phone in`,
      action: { label: "Fix", onPress: onEdit },
    };
  }
  if (status === "offline") {
    return {
      title: `${machine} is offline`,
      detail: "Showing what this phone saved",
      action: { label: "Switch", onPress: onSwitch },
    };
  }
  if (status === "restarting") return { title: `${machine} is restarting`, detail: "Back in a moment", action: null };
  return null;
}

export function MachineHome({ connection, workspaceId, onSwitch, onNewWorkspace }: MachineHomeProps) {
  const { hive, client, connectionId } = connection;
  const status = useSettledStatus(client);
  const { workspaces, error } = useWorkspaces(connectionId, client);
  const [opened, setOpened] = useState<OpenedWorkspace>({ workspaceId, listWhenOpened: workspaces });
  const undoNotice = useUndoNotice();
  const { undoBottom } = useDockLayout();

  if (opened.workspaceId !== workspaceId) setOpened({ workspaceId, listWhenOpened: workspaces });

  const shownId = workspaceToShow(opened, workspaces);
  const workspace = workspaces?.find((candidate) => candidate.id === shownId);
  const isOnline = status === "online";
  const notice =
    statusNotice(status, hive.name, onSwitch, () => openHiveForm({ hiveId: hive.id })) ??
    (error ? { title: "Workspaces did not load", detail: error, action: null } : null);
  const addProject = () => shownId && openFolders(hive.id, shownId);

  return (
    <HiveClientContext value={client}>
      <HomeHeader
        machine={hive.name}
        status={status}
        title={workspace?.name ?? hive.name}
        onSwitch={onSwitch}
        onSearch={() => openSearch(hive.id)}
        onAddProject={shownId && status !== "offline" ? addProject : null}
      />
      {shownId ? (
        <Animated.View key={shownId} entering={arriving} style={styles.body}>
          <WorkspaceBoard
            connectionId={connectionId}
            client={client}
            hiveId={hive.id}
            workspaceId={shownId}
            projects={workspace?.projects ?? null}
            notice={notice}
            onAddProject={addProject}
          />
        </Animated.View>
      ) : (
        <View style={styles.body}>
          {notice && <HomeNotice notice={notice} />}
          {workspaces === null && !notice && (
            <View style={styles.loading}>
              <SkeletonRows label="Loading chats" />
            </View>
          )}
          {workspaces === null && notice && (
            <HomeEmpty title="No saved chats here" detail="They show up when the machine is back online." />
          )}
          {workspaces?.length === 0 && (
            <HomeEmpty
              title="Add a workspace to start"
              detail="A workspace holds the projects you work on together."
              action={isOnline ? { label: "New workspace", onPress: onNewWorkspace } : null}
            />
          )}
        </View>
      )}
      {shownId && workspace?.projects.length !== 0 && (
        <NewChatDock hiveId={hive.id} workspaceId={shownId} />
      )}
      <UndoBar notice={undoNotice} bottom={undoBottom} onHide={hideUndoNotice} />
    </HiveClientContext>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  loading: { paddingTop: space.xl },
});
