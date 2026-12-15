import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { LayoutAnimationConfig } from "react-native-reanimated";
import type { Workspace } from "@desktop/types";
import { clientFor, useHive } from "@/hive/connections";
import { savedHives } from "@/hive/savedHives";
import { useMachineRefresh } from "@/hive/unsavedMachines";
import { usePlace } from "@/hive/usePlace";
import { usePreparedBoards } from "@/hive/usePreparedBoards";
import { FirstRun } from "@/ui/home/FirstRun";
import { MachineHome } from "@/ui/home/MachineHome";
import { NameSheet } from "@/ui/home/NameSheet";
import { SwitcherSheet } from "@/ui/home/SwitcherSheet";

interface NewWorkspace {
  readonly hiveId: string;
  readonly isNaming: boolean;
}

function Home() {
  const { place, openPlace } = usePlace();
  const connection = useHive(place?.hiveId ?? "");
  const [isSwitching, setIsSwitching] = useState(false);
  const [newWorkspace, setNewWorkspace] = useState<NewWorkspace | null>(null);
  const newWorkspaceHive = savedHives().find((hive) => hive.id === newWorkspace?.hiveId);
  useMachineRefresh();
  usePreparedBoards();

  if (!place || !connection) return <FirstRun />;

  const startNaming = (hiveId: string) => setNewWorkspace({ hiveId, isNaming: true });
  const stopNaming = () => setNewWorkspace((current) => current && { ...current, isNaming: false });

  async function createWorkspace(name: string) {
    if (!newWorkspaceHive) return;
    const created = await clientFor(newWorkspaceHive).call<Workspace>("create_workspace", { name });
    openPlace({ hiveId: newWorkspaceHive.id, workspaceId: created.id });
    stopNaming();
    setIsSwitching(false);
  }

  return (
    <View style={styles.screen}>
      <LayoutAnimationConfig skipEntering>
        <MachineHome
          key={connection.connectionId}
          connection={connection}
          workspaceId={place.workspaceId}
          onSwitch={() => setIsSwitching(true)}
          onNewWorkspace={() => startNaming(place.hiveId)}
        />
      </LayoutAnimationConfig>
      <SwitcherSheet
        current={place}
        isOpen={isSwitching}
        onPick={(picked) => {
          openPlace(picked);
          setIsSwitching(false);
        }}
        onNewWorkspace={startNaming}
        onClose={() => setIsSwitching(false)}
      />
      <NameSheet
        title="New workspace"
        name=""
        action="Create"
        machine={newWorkspaceHive?.name}
        isOpen={newWorkspace?.isNaming ?? false}
        onSave={createWorkspace}
        onClose={stopNaming}
      />
    </View>
  );
}

export default Home;

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
