import type { Chat, PermissionDecision } from "@desktop/types";

export interface RequestActions {
  readonly onOpen: (chat: Chat) => void;
  readonly onDecide: (chat: Chat, requestId: string, decision: PermissionDecision) => void;
  readonly onAnswer: (chat: Chat, requestId: string, answers: Record<string, string>) => void;
}
