export interface HiveIdentity {
  name: string;
  version: string;
}

export type HiveStatus = "connecting" | "online" | "offline" | "restarting" | "unauthorized" | "notAllowed";

export interface SocketHandlers {
  onMessage: (text: string) => void;
  onClose: (code: number) => void;
}

export interface HiveSocket {
  send: (text: string) => void;
  close: () => void;
}

export type SocketOpener = (url: string, token: string, handlers: SocketHandlers) => HiveSocket;

export interface HiveClientOptions {
  address: string;
  token: string;
  openSocket?: SocketOpener;
  random?: () => number;
  now?: () => number;
}

type ServerMessage =
  | { type: "hello"; hive: HiveIdentity }
  | { type: "result"; id: string; ok: true; data: unknown }
  | { type: "result"; id: string; ok: false; error: string }
  | { type: "event"; name: string; payload: unknown };

interface PendingCall {
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
}

type EventListener = (payload: unknown) => void;

type HeaderWebSocket = new (
  url: string,
  protocols: undefined,
  options: { headers: Record<string, string> },
) => WebSocket;

export const DEFAULT_PORT = 7878;
export const UNAUTHORIZED_CLOSE_CODE = 4401;
export const HIVE_RESTARTING = "hive-restarting";
const RESTART_RETRY_MS = 2000;
const RESTART_WAIT_MS = 120_000;
const SOCKET_PATH = "/ws";
const WATCH_CHATS_COMMAND = "watch_chats";
const VIEW_CHAT_COMMAND = "view_chat";
const PREFER_IMAGE_REFS_COMMAND = "prefer_image_refs";
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000];
const MAX_JITTER_SHARE = 0.5;
const OFFLINE_MESSAGE = "The hive is not connected";
const DISCONNECTED_MESSAGE = "The hive connection closed";
const SCHEME_PATTERN = /^(wss?):\/\//;
const PORT_PATTERN = /:\d+$/;

export function reconnectDelayMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  return Math.round(ceiling * (1 - MAX_JITTER_SHARE * random()));
}

export function socketUrlOf(address: string): string {
  const trimmed = address.trim().replace(/\/+$/, "");
  const scheme = trimmed.match(SCHEME_PATTERN)?.[1] ?? "ws";
  const rest = trimmed.replace(SCHEME_PATTERN, "");
  const slash = rest.indexOf("/");
  const host = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? SOCKET_PATH : rest.slice(slash);
  const needsDefaultPort = scheme === "ws" && !PORT_PATTERN.test(host);
  return `${scheme}://${needsDefaultPort ? `${host}:${DEFAULT_PORT}` : host}${path}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isServerMessage(value: unknown): value is ServerMessage {
  if (!isRecord(value)) return false;
  if (value.type === "hello") return isRecord(value.hive) && typeof value.hive.name === "string";
  if (value.type === "result") return typeof value.id === "string" && typeof value.ok === "boolean";
  return value.type === "event" && typeof value.name === "string";
}

function parseServerMessage(text: string): ServerMessage | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isServerMessage(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function helloIdentityOf(text: string): HiveIdentity | null {
  const message = parseServerMessage(text);
  return message?.type === "hello" ? message.hive : null;
}

export function authorizationHeaders(token: string): Record<string, string> {
  const trimmed = token.trim();
  return trimmed === "" ? {} : { Authorization: `Bearer ${trimmed}` };
}

export function isRefused(status: HiveStatus): boolean {
  return status === "unauthorized" || status === "notAllowed";
}

export const openWebSocket: SocketOpener = (url, token, handlers) => {
  const AuthorizedWebSocket = WebSocket as unknown as HeaderWebSocket;
  const socket = new AuthorizedWebSocket(url, undefined, { headers: authorizationHeaders(token) });
  socket.onmessage = (message) => handlers.onMessage(String(message.data));
  socket.onclose = (closed) => handlers.onClose(closed.code);
  return { send: (text) => socket.send(text), close: () => socket.close() };
};

export class HiveClient {
  private readonly url: string;
  private readonly token: string;
  private readonly openSocket: SocketOpener;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly pending = new Map<string, PendingCall>();
  private readonly eventListeners = new Map<string, Set<EventListener>>();
  private readonly statusListeners = new Set<() => void>();
  private readonly watchedChats = new Map<string, number>();
  private viewedChat: { chatId: string } | null = null;
  private isInBackground = false;
  private socket: HiveSocket | null = null;
  private status: HiveStatus = "offline";
  private identity: HiveIdentity | null = null;
  private generation = 0;
  private attempt = 0;
  private callCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private isRunning = false;
  private restartingUntil = 0;

  constructor(options: HiveClientOptions) {
    this.url = socketUrlOf(options.address);
    this.token = options.token;
    this.openSocket = options.openSocket ?? openWebSocket;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? (() => Date.now());
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.isRunning = false;
    this.restartingUntil = 0;
    this.disconnect();
    this.setStatus("offline");
  }

  suspend(): void {
    if (!this.isRunning) return;
    this.disconnect();
    this.setStatus("offline");
  }

  resume(): void {
    if (!this.isRunning || this.socket) return;
    this.disconnect();
    this.attempt = 0;
    this.open();
  }

  currentStatus = (): HiveStatus => this.status;

  hiveIdentity(): HiveIdentity | null {
    return this.identity;
  }

  call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
    const socket = this.socket;
    if (this.status !== "online" || !socket) return Promise.reject(new Error(OFFLINE_MESSAGE));
    return this.request<T>(socket, cmd, args);
  }

  watchChat(chatId: string): () => void {
    this.watchedChats.set(chatId, (this.watchedChats.get(chatId) ?? 0) + 1);
    if (this.status === "online") this.announceWatchedChats();
    let isWatching = true;
    return () => {
      if (!isWatching) return;
      isWatching = false;
      this.unwatchChat(chatId);
    };
  }

  private unwatchChat(chatId: string): void {
    const watchers = this.watchedChats.get(chatId) ?? 0;
    if (watchers <= 1) this.watchedChats.delete(chatId);
    else this.watchedChats.set(chatId, watchers - 1);
    if (this.status === "online") this.announceWatchedChats();
  }

  viewChat(chatId: string): () => void {
    const viewing = { chatId };
    this.viewedChat = viewing;
    if (this.status === "online") this.announceViewedChat();
    return () => {
      if (this.viewedChat !== viewing) return;
      this.viewedChat = null;
      if (this.status === "online") this.announceViewedChat();
    };
  }

  enterBackground(): void {
    if (this.isInBackground) return;
    this.isInBackground = true;
    if (this.status === "online") this.announceViewedChat();
  }

  enterForeground(): void {
    if (!this.isInBackground) return;
    this.isInBackground = false;
    if (this.status === "online") this.announceViewedChat();
  }

  shownChatId(): string | null {
    return this.isInBackground ? null : (this.viewedChat?.chatId ?? null);
  }

  private preferImageRefs(): void {
    if (!this.socket) return;
    this.request(this.socket, PREFER_IMAGE_REFS_COMMAND, {}).catch(() => undefined);
  }

  private announceWatchedChats(): void {
    if (!this.socket) return;
    const chatIds = [...this.watchedChats.keys()];
    this.request(this.socket, WATCH_CHATS_COMMAND, { chatIds }).catch(() => undefined);
  }

  private announceViewedChat(): void {
    if (!this.socket) return;
    this.request(this.socket, VIEW_CHAT_COMMAND, { chatId: this.shownChatId() }).catch(() => undefined);
  }

  private request<T>(socket: HiveSocket, cmd: string, args: Record<string, unknown>): Promise<T> {
    this.callCount += 1;
    const id = String(this.callCount);
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (data) => resolve(data as T), reject });
      socket.send(JSON.stringify({ type: "call", id, cmd, args }));
    });
  }

  on(name: string, listener: EventListener): () => void {
    const listeners = this.eventListeners.get(name) ?? new Set<EventListener>();
    listeners.add(listener);
    this.eventListeners.set(name, listeners);
    return () => listeners.delete(listener);
  }

  onStatusChange = (listener: () => void): (() => void) => {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  };

  private open(): void {
    this.generation += 1;
    const generation = this.generation;
    const isCurrent = () => generation === this.generation;
    this.setStatus(this.isRestarting() ? "restarting" : "connecting");
    this.socket = this.openSocket(this.url, this.token, {
      onMessage: (text) => isCurrent() && this.receive(text),
      onClose: (code) => isCurrent() && this.handleClose(code),
    });
  }

  private disconnect(): void {
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.failPending();
  }

  private receive(text: string): void {
    const message = parseServerMessage(text);
    if (!message) return;
    if (message.type === "hello") return this.greet(message.hive);
    if (message.type === "event") return this.receiveEvent(message.name, message.payload);
    this.settle(message);
  }

  private receiveEvent(name: string, payload: unknown): void {
    if (name === HIVE_RESTARTING) {
      this.restartingUntil = this.now() + RESTART_WAIT_MS;
      this.setStatus("restarting");
    }
    this.emit(name, payload);
  }

  private isRestarting(): boolean {
    return this.now() < this.restartingUntil;
  }

  private greet(identity: HiveIdentity): void {
    this.identity = identity;
    this.attempt = 0;
    this.restartingUntil = 0;
    this.preferImageRefs();
    this.announceWatchedChats();
    if (this.shownChatId()) this.announceViewedChat();
    this.setStatus("online");
  }

  emit(name: string, payload: unknown): void {
    this.eventListeners.get(name)?.forEach((listener) => listener(payload));
  }

  private settle(result: Extract<ServerMessage, { type: "result" }>): void {
    const call = this.pending.get(result.id);
    if (!call) return;
    this.pending.delete(result.id);
    if (result.ok) call.resolve(result.data);
    else call.reject(new Error(result.error));
  }

  private handleClose(code: number): void {
    this.disconnect();
    if (code === UNAUTHORIZED_CLOSE_CODE) {
      this.isRunning = false;
      this.setStatus(this.token.trim() === "" ? "notAllowed" : "unauthorized");
      return;
    }
    this.setStatus(this.isRestarting() ? "restarting" : "offline");
    if (this.isRunning) this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const delay = this.isRestarting() ? RESTART_RETRY_MS : reconnectDelayMs(this.attempt, this.random);
    this.attempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private failPending(): void {
    this.pending.forEach((call) => call.reject(new Error(DISCONNECTED_MESSAGE)));
    this.pending.clear();
  }

  private setStatus(status: HiveStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.statusListeners.forEach((listener) => listener());
  }
}
