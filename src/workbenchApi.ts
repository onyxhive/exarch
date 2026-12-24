import { call } from "./backend";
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

type OpenedTerminal = string | { terminalId: string };

function terminalIdOf(opened: OpenedTerminal): string {
  return typeof opened === "string" ? opened : opened.terminalId;
}

export const terminalApi = {
  open: async (target: GitTarget, cols: number, rows: number) =>
    terminalIdOf(await call<OpenedTerminal>("terminal_open", { target, cols, rows })),
  write: (terminalId: string, data: string) => call<void>("terminal_write", { terminalId, data }),
  resize: (terminalId: string, cols: number, rows: number) =>
    call<void>("terminal_resize", { terminalId, cols, rows }),
  close: (terminalId: string) => call<void>("terminal_close", { terminalId }),
};

export const explorerApi = {
  listDir: (target: GitTarget, relPath: string) => call<DirEntry[]>("list_dir", { target, relPath }),
  readFile: (target: GitTarget, relPath: string) => call<FileContent>("read_file", { target, relPath }),
};
