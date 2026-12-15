import { CHAT_UPDATED } from "../../../src/agentEvents.ts";
import type { Chat, TaskStatus } from "@desktop/types";

const SET_STATE_COMMAND = "set_chat_state";

export interface ChatStateClient {
  call<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  on(name: string, listener: (payload: unknown) => void): () => void;
  emit(name: string, payload: unknown): void;
}

export interface ChatStateChange {
  readonly saved: Promise<void>;
  readonly undo: () => Promise<void>;
}

async function saveState(client: ChatStateClient, chat: Chat, state: TaskStatus): Promise<void> {
  client.emit(CHAT_UPDATED, { ...chat, state, updatedAt: Date.now() });
  let hasNewerUpdate = false;
  const stopListening = client.on(CHAT_UPDATED, (updated) => {
    if ((updated as Chat).id === chat.id) hasNewerUpdate = true;
  });
  try {
    await client.call(SET_STATE_COMMAND, { chatId: chat.id, state });
  } catch (failure) {
    if (!hasNewerUpdate) client.emit(CHAT_UPDATED, chat);
    throw failure;
  } finally {
    stopListening();
  }
}

export function changeChatState(client: ChatStateClient, chat: Chat, state: TaskStatus): ChatStateChange {
  const saved = saveState(client, chat, state);

  async function undo(): Promise<void> {
    const isSaved = await saved.then(
      () => true,
      () => false,
    );
    if (isSaved) await saveState(client, { ...chat, state }, chat.state);
  }

  return { saved, undo };
}
