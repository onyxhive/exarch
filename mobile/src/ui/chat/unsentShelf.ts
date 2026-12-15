import { withoutOutgoing, type Outgoing } from "./outbox.ts";

export interface SavedMessage {
  readonly id: string;
  readonly text: string;
  readonly knownIds: readonly string[];
}

export interface UnsentStorage {
  readonly read: (key: string) => readonly SavedMessage[] | null;
  readonly write: (key: string, messages: readonly SavedMessage[]) => void;
  readonly forget: (key: string) => void;
}

const MAX_SAVED_KNOWN_IDS = 40;

function isSavedMessage(value: unknown): value is SavedMessage {
  if (typeof value !== "object" || value === null) return false;
  const { id, text, knownIds } = value as Partial<Record<keyof SavedMessage, unknown>>;
  return typeof id === "string" && typeof text === "string" && Array.isArray(knownIds);
}

export function isSavedMessageList(value: unknown): value is SavedMessage[] {
  return Array.isArray(value) && value.every(isSavedMessage);
}

function savedFrom({ id, text, knownIds }: Outgoing): SavedMessage {
  return { id, text, knownIds: [...knownIds].slice(-MAX_SAVED_KNOWN_IDS) };
}

function restored({ id, text, knownIds }: SavedMessage): Outgoing {
  return { id, text, images: [], isFailed: true, knownIds: new Set(knownIds) };
}

export class UnsentShelf {
  private readonly storage: UnsentStorage;
  private readonly messagesByChat = new Map<string, readonly Outgoing[]>();
  private readonly listeners = new Set<() => void>();

  constructor(storage: UnsentStorage) {
    this.storage = storage;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  messagesIn(key: string): readonly Outgoing[] {
    const held = this.messagesByChat.get(key);
    if (held) return held;
    const messages = (this.storage.read(key) ?? []).map(restored);
    this.messagesByChat.set(key, messages);
    return messages;
  }

  keep(key: string, outgoing: Outgoing): void {
    const others = withoutOutgoing(this.messagesIn(key), outgoing.id);
    this.replace(key, [...others, { ...outgoing, isFailed: true }]);
  }

  discard(key: string, id: string): void {
    const messages = this.messagesIn(key);
    const remaining = withoutOutgoing(messages, id);
    if (remaining.length < messages.length) this.replace(key, remaining);
  }

  private replace(key: string, messages: readonly Outgoing[]): void {
    this.messagesByChat.set(key, messages);
    const savable = messages.filter(({ images }) => images.length === 0);
    if (savable.length > 0) this.storage.write(key, savable.map(savedFrom));
    else this.storage.forget(key);
    this.listeners.forEach((listener) => listener());
  }
}
