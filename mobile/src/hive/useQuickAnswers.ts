import { useCallback, useState } from "react";
import type { Chat, PermissionDecision } from "@desktop/types";
import type { HiveClient } from "./client";
import { errorMessage } from "./connections";

const UPDATE_WAIT_MS = 4000;

type Answered = ReadonlyMap<string, number>;

function without(answered: Answered, chatId: string): Answered {
  const remaining = new Map(answered);
  remaining.delete(chatId);
  return remaining;
}

export function isAnswered(answered: Answered, chat: Chat): boolean {
  return answered.get(chat.id) === chat.updatedAt;
}

export function useQuickAnswers(client: HiveClient) {
  const [answered, setAnswered] = useState<Answered>(new Map());
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(
    async (chat: Chat, command: string, args: Record<string, unknown>) => {
      const bringBack = () => setAnswered((current) => without(current, chat.id));
      setError(null);
      setAnswered((current) => new Map(current).set(chat.id, chat.updatedAt));
      try {
        await client.call(command, { chatId: chat.id, ...args });
        setTimeout(bringBack, UPDATE_WAIT_MS);
      } catch (failure) {
        bringBack();
        setError(errorMessage(failure));
      }
    },
    [client],
  );

  const decide = useCallback(
    (chat: Chat, requestId: string, decision: PermissionDecision) =>
      void send(chat, "answer_permission", { requestId, decision }),
    [send],
  );

  const answer = useCallback(
    (chat: Chat, requestId: string, answers: Record<string, string>) =>
      void send(chat, "answer_question", { requestId, answers }),
    [send],
  );

  const dismissError = useCallback(() => setError(null), []);

  return { answered, decide, answer, error, dismissError };
}
