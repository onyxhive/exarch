import { call, callOn } from "./backend";
import type { GitTarget } from "./gitApi";

export const TERMINAL_OUTPUT = "terminal-output";
export const TERMINAL_EXITED = "terminal-exited";

export interface TerminalOutput {
  terminalId: string;
  data: string;
}

export interface TerminalExited {
  terminalId: string;
  code: number | null;
}

export interface DirEntry {
  name: string;
  isDir: boolean;
  size: number;
  modified: number | null;
  isIgnored: boolean;
  isSecret: boolean;
}

export interface FileContent {
  text: string | null;
  isBinary: boolean;
  isTruncated: boolean;
  size: number;
}

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface OpenedTerminal {
  terminalId: string;
  reattachKey: string | null;
}

export interface AttachedTerminal {
  scrollback: string;
}

type OpenAnswer = string | { terminalId: string; reattachKey: string };

function openedTerminalOf(answer: OpenAnswer): OpenedTerminal {
  return typeof answer === "string" ? { terminalId: answer, reattachKey: null } : answer;
}

export const terminalApi = {
  open: async (machineId: string, target: GitTarget, size: TerminalSize) =>
    openedTerminalOf(await callOn<OpenAnswer>(machineId, "terminal_open", { target, ...size })),
  attach: (machineId: string, terminalId: string, reattachKey: string) =>
    callOn<AttachedTerminal>(machineId, "terminal_attach", { terminalId, reattachKey }),
  write: (machineId: string, terminalId: string, data: string) =>
    callOn<void>(machineId, "terminal_write", { terminalId, data }),
  resize: (machineId: string, terminalId: string, size: TerminalSize) =>
    callOn<void>(machineId, "terminal_resize", { terminalId, ...size }),
  close: (machineId: string, terminalId: string) => callOn<void>(machineId, "terminal_close", { terminalId }),
};

export const explorerApi = {
  listDir: (target: GitTarget, relPath: string) => call<DirEntry[]>("list_dir", { target, relPath }),
  readFile: (target: GitTarget, relPath: string) => call<FileContent>("read_file", { target, relPath }),
};
