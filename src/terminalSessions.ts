import { listen } from "./backend";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import { useSyncExternalStore } from "react";
import { openLink } from "./links";
import { activeMachineId, onActiveMachineReconnected, onLeavingMachine } from "./machines";
import { onSchemeChange, terminalTheme } from "./terminalTheme";
import {
  TERMINAL_EXITED,
  TERMINAL_OUTPUT,
  terminalApi,
  type OpenedTerminal,
  type TerminalExited,
  type TerminalOutput,
} from "./workbenchApi";

const INITIAL_COLUMNS = 80;
const INITIAL_ROWS = 24;
const FONT_SIZE = 12.5;
const LINE_HEIGHT = 1.6;
const TERMINAL_FONT = 'ui-monospace, "SF Mono", Menlo, monospace';
const SCROLLBACK_LINES = 5000;
const EXITED_NOTICE = "\r\n\x1b[2m[process exited]\x1b[0m\r\n";
const LOST_NOTICE = "\r\n\x1b[2m[terminal lost while the machine was away]\x1b[0m\r\n";
const MAX_EARLY_TERMINALS = 8;
const MAX_EARLY_CHUNKS = 256;
const INITIAL_SIZE = { cols: INITIAL_COLUMNS, rows: INITIAL_ROWS };

export interface TerminalSession {
  id: string;
  machineId: string;
  reattachKey: string | null;
  hasInputFailed: boolean;
  chatId: string;
  label: string;
  terminal: Terminal;
  fit: FitAddon;
  host: HTMLDivElement;
  isAttached: boolean;
  hasExited: boolean;
}

export interface ChatTerminals {
  sessions: TerminalSession[];
  activeId: string | null;
}

const NO_TERMINALS: ChatTerminals = { sessions: [], activeId: null };

let sessions: TerminalSession[] = [];
const activeByChat = new Map<string, string>();
const labelCounts = new Map<string, number>();
const openingCounts = new Map<string, number>();
const earlyOutput = new Map<string, string[]>();
const snapshots = new Map<string, ChatTerminals>();
const subscribers = new Set<() => void>();
let isListening = false;

function notify() {
  snapshots.clear();
  subscribers.forEach((subscriber) => subscriber());
}

function sessionWith(terminalId: string): TerminalSession | undefined {
  return sessions.find((session) => session.id === terminalId);
}

function receiveOutput({ terminalId, data }: TerminalOutput) {
  const session = sessionWith(terminalId);
  if (session) {
    session.terminal.write(data);
    return;
  }
  holdEarlyOutput(terminalId, data);
}

function holdEarlyOutput(terminalId: string, data: string) {
  const oldestId = earlyOutput.keys().next().value;
  if (!earlyOutput.has(terminalId) && earlyOutput.size >= MAX_EARLY_TERMINALS && oldestId !== undefined) {
    earlyOutput.delete(oldestId);
  }
  earlyOutput.set(terminalId, [...(earlyOutput.get(terminalId) ?? []), data].slice(-MAX_EARLY_CHUNKS));
}

function markLost(session: TerminalSession) {
  if (session.hasExited) return;
  session.hasExited = true;
  session.terminal.write(LOST_NOTICE);
  notify();
}

function reportInputFailure(session: TerminalSession, error: unknown) {
  if (session.hasInputFailed) return;
  session.hasInputFailed = true;
  session.terminal.write(`\r\n\x1b[2m[input not sent: ${String(error)}]\x1b[0m\r\n`);
}

function sendInput(session: TerminalSession, data: string) {
  terminalApi.write(session.machineId, session.id, data).then(
    () => (session.hasInputFailed = false),
    (error: unknown) => reportInputFailure(session, error),
  );
}

async function reattach(session: TerminalSession, reattachKey: string) {
  try {
    const { scrollback } = await terminalApi.attach(session.machineId, session.id, reattachKey);
    session.terminal.reset();
    session.terminal.write(scrollback);
    session.hasInputFailed = false;
    const size = { cols: session.terminal.cols, rows: session.terminal.rows };
    void terminalApi.resize(session.machineId, session.id, size).catch(() => undefined);
  } catch {
    markLost(session);
  }
}

function reattachActiveMachineTerminals() {
  const machineId = activeMachineId();
  for (const session of sessions) {
    if (session.machineId !== machineId || session.hasExited || !session.reattachKey) continue;
    void reattach(session, session.reattachKey);
  }
}

onActiveMachineReconnected(reattachActiveMachineTerminals);
onLeavingMachine(closeAllTerminals);

function receiveExit({ terminalId }: TerminalExited) {
  const session = sessionWith(terminalId);
  if (!session || session.hasExited) return;
  session.hasExited = true;
  session.terminal.write(EXITED_NOTICE);
  notify();
}

function startListening() {
  if (isListening) return;
  isListening = true;
  void listen<TerminalOutput>(TERMINAL_OUTPUT, (event) => receiveOutput(event.payload));
  void listen<TerminalExited>(TERMINAL_EXITED, (event) => receiveExit(event.payload));
  onSchemeChange(() => {
    const theme = terminalTheme();
    sessions.forEach((session) => (session.terminal.options.theme = theme));
  });
}

function nextLabel(chatId: string): string {
  const count = (labelCounts.get(chatId) ?? 0) + 1;
  labelCounts.set(chatId, count);
  return `Terminal ${count}`;
}

function createTerminal(): { terminal: Terminal; fit: FitAddon } {
  const terminal = new Terminal({
    fontFamily: TERMINAL_FONT,
    fontSize: FONT_SIZE,
    lineHeight: LINE_HEIGHT,
    cursorBlink: true,
    scrollback: SCROLLBACK_LINES,
    theme: terminalTheme(),
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.loadAddon(new WebLinksAddon((_event, url) => void openLink(url)));
  return { terminal, fit };
}

function register(session: TerminalSession) {
  sessions = [...sessions, session];
  activeByChat.set(session.chatId, session.id);
  earlyOutput.get(session.id)?.forEach((data) => session.terminal.write(data));
  earlyOutput.delete(session.id);
  session.terminal.onData((data) => sendInput(session, data));
  session.terminal.onResize((size) => {
    if (!session.hasExited) void terminalApi.resize(session.machineId, session.id, size).catch(() => undefined);
  });
  notify();
}

function countOpening(chatId: string, change: number) {
  openingCounts.set(chatId, (openingCounts.get(chatId) ?? 0) + change);
}

async function spawnShell(machineId: string, chatId: string): Promise<OpenedTerminal> {
  countOpening(chatId, 1);
  try {
    return await terminalApi.open(machineId, { chat: chatId }, INITIAL_SIZE);
  } finally {
    countOpening(chatId, -1);
  }
}

export async function openTerminal(chatId: string, initialInput?: string): Promise<void> {
  startListening();
  const { terminal, fit } = createTerminal();
  const machineId = activeMachineId();
  let opened: OpenedTerminal;
  try {
    opened = await spawnShell(machineId, chatId);
  } catch (error) {
    terminal.dispose();
    throw error;
  }
  if (machineId !== activeMachineId()) {
    terminal.dispose();
    void terminalApi.close(machineId, opened.terminalId).catch(() => undefined);
    return;
  }
  const host = document.createElement("div");
  host.className = "h-full w-full";
  const label = nextLabel(chatId);
  const { terminalId, reattachKey } = opened;
  const session: TerminalSession = {
    id: terminalId,
    machineId,
    reattachKey,
    hasInputFailed: false,
    chatId,
    label,
    terminal,
    fit,
    host,
    isAttached: false,
    hasExited: false,
  };
  register(session);
  if (initialInput) await terminalApi.write(machineId, terminalId, `${initialInput}\r`);
}

export async function openFirstTerminal(chatId: string): Promise<void> {
  const isOpening = (openingCounts.get(chatId) ?? 0) > 0;
  if (isOpening || sessions.some((session) => session.chatId === chatId)) return;
  await openTerminal(chatId);
}

export function closeTerminal(terminalId: string) {
  const session = sessionWith(terminalId);
  if (!session) return;
  if (!session.hasExited) void terminalApi.close(session.machineId, terminalId).catch(() => undefined);
  session.terminal.dispose();
  session.host.remove();
  sessions = sessions.filter((candidate) => candidate.id !== terminalId);
  if (activeByChat.get(session.chatId) === terminalId) {
    const fallback = sessions.findLast((candidate) => candidate.chatId === session.chatId);
    if (fallback) activeByChat.set(session.chatId, fallback.id);
    else activeByChat.delete(session.chatId);
  }
  notify();
}

export function closeAllTerminals() {
  [...sessions].forEach((session) => closeTerminal(session.id));
  labelCounts.clear();
}

export function selectTerminal(session: TerminalSession) {
  activeByChat.set(session.chatId, session.id);
  notify();
}

export function attachTerminal(session: TerminalSession, container: HTMLElement) {
  container.append(session.host);
  if (session.isAttached) return;
  session.isAttached = true;
  session.terminal.open(session.host);
}

function chatTerminals(chatId: string): ChatTerminals {
  const cached = snapshots.get(chatId);
  if (cached) return cached;
  const owned = sessions.filter((session) => session.chatId === chatId);
  const snapshot = owned.length === 0 ? NO_TERMINALS : { sessions: owned, activeId: activeByChat.get(chatId) ?? null };
  snapshots.set(chatId, snapshot);
  return snapshot;
}

function subscribe(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
}

export function useChatTerminals(chatId: string): ChatTerminals {
  return useSyncExternalStore(subscribe, () => chatTerminals(chatId));
}
