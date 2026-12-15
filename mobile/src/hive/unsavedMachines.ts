import { useEffect } from "react";
import { AppState } from "react-native";
import { isSameMachine, machineStateOf, type MachineState, type TailnetMachine } from "./discovery";
import { refreshMachines, useDiscovery } from "./machines";
import { useSavedHives } from "./savedHives";

export interface UnsavedMachine {
  readonly machine: TailnetMachine;
  readonly state: Exclude<MachineState, "hive">;
}

const FIRST_LOOK_DELAY_MS = 1500;

export function useUnsavedMachines(): UnsavedMachine[] {
  const hives = useSavedHives();
  const { machines, probes } = useDiscovery();
  return machines
    .filter((machine) => !hives.some((hive) => isSameMachine(hive.address, machine)))
    .flatMap((machine): UnsavedMachine[] => {
      const state = machineStateOf(machine, probes[machine.dnsName]);
      return state === "hive" ? [] : [{ machine, state }];
    });
}

export function useMachineRefresh(): void {
  useEffect(() => {
    const firstLook = setTimeout(() => void refreshMachines(), FIRST_LOOK_DELAY_MS);
    const subscription = AppState.addEventListener("change", (state) => state === "active" && void refreshMachines());
    return () => {
      clearTimeout(firstLook);
      subscription.remove();
    };
  }, []);
}
