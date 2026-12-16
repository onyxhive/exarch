import type { SendState } from "./threadRows.ts";

export type MessageAction = "copy" | "resend";

interface HeldMessage {
  readonly text: string;
  readonly sendState: SendState;
  readonly canResend: boolean;
}

export function messageActions({ text, sendState, canResend }: HeldMessage): readonly MessageAction[] {
  const actions: MessageAction[] = [];
  if (text.trim() !== "") actions.push("copy");
  if (sendState === "sent" && canResend) actions.push("resend");
  return actions;
}
