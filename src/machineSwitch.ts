import { api } from "./api";
import { activeMachineId, chooseMachine } from "./machines";
import { closeAllTerminals } from "./terminalSessions";

export function switchMachine(machineId: string) {
  if (machineId === activeMachineId()) return;
  closeAllTerminals();
  void api.viewChatOnDesktop(null).catch(() => undefined);
  chooseMachine(machineId);
}
