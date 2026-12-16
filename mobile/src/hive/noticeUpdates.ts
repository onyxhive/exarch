import type { Chat } from "@desktop/types";
import { needsNotice, withChatChanged, withChatShown, type MachineNotices } from "./notices.ts";

export interface ChatUpdate {
  readonly chat: Chat;
  readonly isGuess: boolean;
}

export class NoticeUpdates {
  private readonly changedByHand = new Set<string>();

  appliedTo(notices: MachineNotices, { chat, isGuess }: ChatUpdate): MachineNotices {
    if (isGuess && needsNotice(chat)) {
      this.changedByHand.add(chat.id);
      return notices;
    }
    const changed = withChatChanged(notices, chat);
    if (isGuess || !this.changedByHand.delete(chat.id)) return changed;
    return withChatShown(changed, chat);
  }
}
