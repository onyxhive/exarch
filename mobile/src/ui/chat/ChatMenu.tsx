import { router } from "expo-router";
import type { Chat } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { useChatDone } from "@/hive/useChatDone";
import { ActionSheet, type MenuAction } from "../ActionSheet";

interface ChatMenuProps {
  client: HiveClient;
  hiveId: string;
  chatId: string;
  chat: Chat | null;
  isOpen: boolean;
  onClose: () => void;
}

type ChatPage = "/[hiveId]/changes/[chatId]" | "/[hiveId]/files/[chatId]" | "/[hiveId]/git/[chatId]";

function goHome(): void {
  if (router.canDismiss()) router.dismissAll();
  else router.replace("/");
}

export function ChatMenu({ client, hiveId, chatId, chat, isOpen, onClose }: ChatMenuProps) {
  const { markDone, reopen } = useChatDone(client);
  const open = (pathname: ChatPage) => () => router.push({ pathname, params: { hiveId, chatId } });

  function stateActions(): MenuAction[] {
    if (chat?.state === "done") return [{ label: "Reopen", icon: "undo", onPress: () => reopen(chat) }];
    if (chat?.state !== "review" && chat?.state !== "failed") return [];
    const finish = () => {
      markDone(chat);
      goHome();
    };
    return [{ label: "Mark done", icon: "check", onPress: finish }];
  }

  return (
    <ActionSheet
      isKeptReady
      isOpen={isOpen}
      onClose={onClose}
      actions={[
        ...stateActions(),
        { label: "Changes", icon: "diff", onPress: open("/[hiveId]/changes/[chatId]") },
        { label: "Files", icon: "folder", onPress: open("/[hiveId]/files/[chatId]") },
        { label: "Git", icon: "branch", onPress: open("/[hiveId]/git/[chatId]") },
        {
          label: "Terminal",
          icon: "terminal",
          onPress: () => router.push({ pathname: "/[hiveId]/terminal/session", params: { hiveId, chatId } }),
        },
      ]}
    />
  );
}
