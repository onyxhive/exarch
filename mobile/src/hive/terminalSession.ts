export type TerminalTarget = { chat: string } | { project: string };

export interface GridSize {
  cols: number;
  rows: number;
}

export interface OpenedTerminal {
  terminalId: string;
  reattachKey: string;
}

export interface TerminalOutput {
  terminalId: string;
  data: string;
}

export interface TerminalExited {
  terminalId: string;
  code: number | null;
}

export type PageMessage =
  | ({ type: "ready" } & GridSize)
  | ({ type: "resize" } & GridSize)
  | { type: "input"; data: string }
  | { type: "cursorMode"; isApplication: boolean }
  | { type: "copy"; text: string };

export type ArrowDirection = "up" | "down" | "right" | "left";

export type ExtraKey =
  | { kind: "text"; label: string; name: string; text: string }
  | { kind: "arrow"; label: string; name: string; direction: ArrowDirection }
  | { kind: "control"; label: string; name: string };

export type PageCall = "write" | "reset" | "setFontSize" | "paste" | "copy" | "focus";

export const TERMINAL_OUTPUT = "terminal-output";
export const TERMINAL_EXITED = "terminal-exited";
export const MIN_FONT_SIZE = 9;
export const MAX_FONT_SIZE = 24;
export const DEFAULT_FONT_SIZE = 13;
export const MAX_INPUT_UNITS = 16 * 1024;

const MAX_GRID_DIMENSION = 1000;
const CONTROL_MASK = 0x1f;
const DELETE = "\x7f";
const ESCAPE = "\x1b";
const ARROW_LETTER: Record<ArrowDirection, string> = { up: "A", down: "B", right: "C", left: "D" };
const CONTROLLABLE = /^[@-_a-z?]$/;

export const EXTRA_KEYS: ExtraKey[] = [
  { kind: "text", label: "esc", name: "Escape", text: ESCAPE },
  { kind: "text", label: "tab", name: "Tab", text: "\t" },
  { kind: "control", label: "ctrl", name: "Control" },
  { kind: "arrow", label: "←", name: "Left arrow", direction: "left" },
  { kind: "arrow", label: "↑", name: "Up arrow", direction: "up" },
  { kind: "arrow", label: "↓", name: "Down arrow", direction: "down" },
  { kind: "arrow", label: "→", name: "Right arrow", direction: "right" },
  { kind: "text", label: "|", name: "Pipe", text: "|" },
  { kind: "text", label: "~", name: "Tilde", text: "~" },
  { kind: "text", label: "/", name: "Slash", text: "/" },
  { kind: "text", label: "-", name: "Dash", text: "-" },
];

export function chatTerminal(chatId: string): TerminalTarget {
  return { chat: chatId };
}

export function projectTerminal(projectId: string): TerminalTarget {
  return { project: projectId };
}

export function withControl(data: string): string {
  if (data === "?") return DELETE;
  if (!CONTROLLABLE.test(data)) return data;
  return String.fromCharCode(data.toUpperCase().charCodeAt(0) & CONTROL_MASK);
}

export function arrowSequence(direction: ArrowDirection, isApplicationCursor: boolean): string {
  return `${ESCAPE}${isApplicationCursor ? "O" : "["}${ARROW_LETTER[direction]}`;
}

export function inputChunks(data: string, maxUnits: number = MAX_INPUT_UNITS): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < data.length) {
    let end = Math.min(start + maxUnits, data.length);
    const isSplittingPair = end < data.length && isHighSurrogate(data.charCodeAt(end - 1));
    if (isSplittingPair) end -= 1;
    chunks.push(data.slice(start, end));
    start = end;
  }
  return chunks;
}

export function clampedFontSize(size: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
}

export function pageCall(call: PageCall, argument?: string | number): string {
  const encoded = argument === undefined ? "" : JSON.stringify(argument);
  return `window.exarchTerminal && window.exarchTerminal.${call}(${encoded});true;`;
}

export function parsePageMessage(raw: string): PageMessage | null {
  const message = parsedObject(raw);
  if (!message) return null;
  switch (message.type) {
    case "ready":
    case "resize":
      return isGridSize(message) ? { type: message.type, cols: message.cols, rows: message.rows } : null;
    case "input":
      return typeof message.data === "string" ? { type: "input", data: message.data } : null;
    case "cursorMode":
      return typeof message.isApplication === "boolean"
        ? { type: "cursorMode", isApplication: message.isApplication }
        : null;
    case "copy":
      return typeof message.text === "string" ? { type: "copy", text: message.text } : null;
    default:
      return null;
  }
}

export function exitLabel(code: number | null): string {
  return code === null || code === 0 ? "The shell exited." : `The shell exited with code ${code}.`;
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function parsedObject(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isGridDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_GRID_DIMENSION;
}

function isGridSize(message: Record<string, unknown>): message is Record<string, unknown> & GridSize {
  return isGridDimension(message.cols) && isGridDimension(message.rows);
}

export interface HeldEvents {
  output: string;
  exitCode: number | null | undefined;
}

export class EarlyEvents {
  private isHoldingEvents = false;
  private readonly output = new Map<string, string>();
  private readonly exits = new Map<string, number | null>();

  get isHolding(): boolean {
    return this.isHoldingEvents;
  }

  hold(): void {
    this.isHoldingEvents = true;
    this.output.clear();
    this.exits.clear();
  }

  addOutput(output: TerminalOutput): void {
    this.output.set(output.terminalId, (this.output.get(output.terminalId) ?? "") + output.data);
  }

  addExit(exited: TerminalExited): void {
    this.exits.set(exited.terminalId, exited.code);
  }

  release(terminalId: string): HeldEvents {
    const held = { output: this.output.get(terminalId) ?? "", exitCode: this.exits.get(terminalId) };
    this.isHoldingEvents = false;
    this.output.clear();
    this.exits.clear();
    return held;
  }
}
