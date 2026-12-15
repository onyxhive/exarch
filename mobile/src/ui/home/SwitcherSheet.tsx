import { use, useEffect, useRef, useState, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { AwakeContext } from "@/hive/AwakeContext";
import { useHive } from "@/hive/connections";
import { isSameMachine, type MachineState } from "@/hive/discovery";
import { MIN_MACHINES } from "@/hive/fanOut";
import type { Place } from "@/hive/lastPlace";
import { machineKindOf } from "@/hive/machineKind";
import { refreshMachines, useDiscovery } from "@/hive/machines";
import { useSavedHives, type SavedHive } from "@/hive/savedHives";
import { useOnlineHiveId } from "@/hive/useOnlineHiveId";
import { useUnsavedMachines } from "@/hive/unsavedMachines";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { Sheet } from "@/ui/Sheet";
import { colors, radii, space, TOUCH_TARGET, type } from "@/ui/theme";
import { openHiveForm, openWorkspace } from "./links";
import { MachineSection } from "./MachineSection";
import { SheetRow } from "./SheetRow";
import { UsageCards } from "./UsageCards";

interface SwitcherSheetProps {
  current: Place;
  isOpen: boolean;
  onPick: (place: Place) => void;
  onNewWorkspace: (hiveId: string) => void;
  onClose: () => void;
}

interface SavedMachineProps {
  hive: SavedHive;
  system: string | undefined;
  current: Place;
  isUnfolded: boolean | undefined;
  onFold: (isUnfolded: boolean) => void;
  onPick: (place: Place) => void;
  onNewWorkspace: (hiveId: string) => void;
  onLeave: (go: () => void) => void;
}

const OTHER_MACHINE_STATE: Record<Exclude<MachineState, "hive" | "needsToken">, string> = {
  checking: "Checking",
  noHive: "Exarch is not running",
  offline: "Offline",
};
const SPEND_ICON_SIZE = 19;

function SavedMachine({ hive, system, current, onPick, onNewWorkspace, ...section }: SavedMachineProps) {
  const connection = useHive(hive.id);
  if (!connection) return null;
  return (
    <MachineSection
      key={connection.connectionId}
      connection={connection}
      system={system}
      isCurrent={current.hiveId === hive.id}
      openedWorkspaceId={current.workspaceId}
      onPick={(workspaceId) => onPick({ hiveId: hive.id, workspaceId })}
      onNewWorkspace={() => onNewWorkspace(hive.id)}
      onManage={(workspaceId) => openWorkspace(hive.id, workspaceId)}
      {...section}
    />
  );
}

function AccountUsage({ preferredHiveId }: { preferredHiveId: string }) {
  const connection = useHive(useOnlineHiveId(preferredHiveId));
  return connection && <UsageCards key={connection.connectionId} client={connection.client} />;
}

function OtherMachines({ onLeave }: { onLeave: (go: () => void) => void }) {
  const [isShown, setIsShown] = useState(false);
  const unsaved = useUnsavedMachines();
  const others = unsaved.flatMap(({ machine, state }) => (state === "needsToken" ? [] : [{ machine, state }]));
  return (
    <>
      {unsaved
        .filter(({ state }) => state === "needsToken")
        .map(({ machine }) => (
          <View key={machine.dnsName} style={styles.row}>
            <SheetRow
              icon={machineKindOf(machine.name, machine.os)}
              title={machine.name}
              detail="Needs a token for this phone"
              isOnline={false}
              accessibilityHint="Opens the machine form"
              onPress={() =>
                onLeave(() => openHiveForm({ name: machine.name, address: machine.dnsName, advanced: "open" }))
              }
            />
          </View>
        ))}
      {others.length > 0 && (
        <View style={styles.row}>
          <SheetRow
            icon="layers"
            title="Other machines"
            isExpanded={isShown}
            isQuiet
            onPress={() => setIsShown(!isShown)}
            trailing={
              <>
                <Text style={styles.count}>{others.length}</Text>
                <View style={isShown && styles.turned}>
                  <Icon name="chevronDown" strokeWidth={2} color={colors.dim} />
                </View>
              </>
            }
          />
        </View>
      )}
      {isShown &&
        others.map(({ machine, state }) => (
          <SheetRow
            key={machine.dnsName}
            icon={machineKindOf(machine.name, machine.os)}
            title={machine.name}
            detail={OTHER_MACHINE_STATE[state]}
            isOnline={false}
            isQuiet
          />
        ))}
    </>
  );
}

function SwitcherContent({
  current,
  folds,
  onFold,
  onPick,
  onNewWorkspace,
  onLeave,
}: Pick<SwitcherSheetProps, "current" | "onPick" | "onNewWorkspace"> & {
  folds: ReadonlyMap<string, boolean>;
  onFold: (hiveId: string, isUnfolded: boolean) => void;
  onLeave: (go: () => void) => void;
}) {
  const hives = useSavedHives();
  const { machines } = useDiscovery();
  const isAwake = use(AwakeContext);

  useEffect(() => {
    if (isAwake) void refreshMachines();
  }, [isAwake]);

  return (
    <>
      <AccountUsage preferredHiveId={current.hiveId} />
      <View style={styles.machines}>
        {hives.map((hive) => (
          <SavedMachine
            key={hive.id}
            hive={hive}
            system={machines.find((machine) => isSameMachine(hive.address, machine))?.os}
            current={current}
            isUnfolded={folds.get(hive.id)}
            onFold={(isUnfolded) => onFold(hive.id, isUnfolded)}
            onPick={onPick}
            onNewWorkspace={onNewWorkspace}
            onLeave={onLeave}
          />
        ))}
        <OtherMachines onLeave={onLeave} />
        {hives.length >= MIN_MACHINES && (
          <View style={styles.row}>
            <SheetRow
              icon="stack"
              title="Runs on several machines"
              onPress={() => onLeave(() => router.push("/runs"))}
            />
          </View>
        )}
        <View style={styles.row}>
          <SheetRow icon="plus" title="Add machine" onPress={() => onLeave(() => openHiveForm())} />
        </View>
      </View>
    </>
  );
}

export function SwitcherSheet({ current, isOpen, onPick, onNewWorkspace, onClose }: SwitcherSheetProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());

  function leave(go: () => void) {
    onClose();
    go();
  }

  return (
    <Sheet
      title="Usage"
      isKeptReady
      isOpen={isOpen}
      onClose={onClose}
      scrollableRef={scroller}
      trailing={
        <PressableScale
          style={styles.spend}
          onPress={() => leave(() => router.push("/usage"))}
          accessibilityLabel="Spend on every machine"
        >
          <Text style={styles.spendLabel}>Spend</Text>
          <Icon name="chevronRight" size={SPEND_ICON_SIZE} color={colors.soft} />
        </PressableScale>
      }
    >
      <ScrollView ref={scroller} showsVerticalScrollIndicator={false}>
        <SwitcherContent
          current={current}
          folds={folds}
          onFold={(hiveId, isUnfolded) => setFolds(new Map(folds).set(hiveId, isUnfolded))}
          onPick={onPick}
          onNewWorkspace={onNewWorkspace}
          onLeave={leave}
        />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  machines: { paddingHorizontal: space.md, paddingBottom: space.md },
  row: { marginTop: space.sm },
  count: { ...type.label, color: colors.dim, fontVariant: ["tabular-nums"] },
  turned: { transform: [{ rotate: "180deg" }] },
  spend: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    minHeight: TOUCH_TARGET - 4,
    paddingLeft: 14,
    paddingRight: space.sm,
    borderRadius: radii.pill,
  },
  spendLabel: { ...type.body, color: colors.soft },
});
