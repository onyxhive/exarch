import { useEffect, useRef, useState } from "react";
import { SIDE_CHAT_UPDATED } from "./agentEvents";
import { api } from "./api";
import { listen } from "./backend";
import type { Chat } from "./types";

export const NEW_SIDE_CHAT = "new";

type OpenSideChat = string | typeof NEW_SIDE_CHAT;

function withUpdated(sideChats: Chat[], updated: Chat): Chat[] {
  if (!sideChats.some((sideChat) => sideChat.id === updated.id)) return [updated, ...sideChats];
  return sideChats.map((sideChat) => (sideChat.id === updated.id ? updated : sideChat));
}

function latestOpenOf(sideChats: Chat[]): Chat | undefined {
  return sideChats.find((sideChat) => sideChat.state !== "done");
}

export function useSideChats(parentChatId: string | null, onError: (message: string) => void) {
  const [sideChatsByParent, setSideChatsByParent] = useState<Record<string, Chat[]>>({});
  const [openByParent, setOpenByParent] = useState<Record<string, OpenSideChat>>({});
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  function remember(updated: Chat) {
    const parentId = updated.parentChatId;
    if (!parentId) return;
    setSideChatsByParent((current) => ({ ...current, [parentId]: withUpdated(current[parentId] ?? [], updated) }));
  }

  useEffect(() => {
    const subscription = listen<Chat>(SIDE_CHAT_UPDATED, ({ payload }) => remember(payload));
    return () => void subscription.then((unlisten) => unlisten());
  }, []);

  useEffect(() => {
    if (!parentChatId) return;
    api.listSideChats(parentChatId).then(
      (listed) => setSideChatsByParent((current) => ({ ...current, [parentChatId]: listed })),
      (error) => onErrorRef.current(String(error)),
    );
  }, [parentChatId]);

  const sideChats = parentChatId ? (sideChatsByParent[parentChatId] ?? []) : [];
  const openSideChat = parentChatId ? openByParent[parentChatId] : undefined;
  const activeSideChat = sideChats.find((sideChat) => sideChat.id === openSideChat) ?? null;

  function setOpen(next: OpenSideChat | null) {
    if (!parentChatId) return;
    setOpenByParent(({ [parentChatId]: _closed, ...rest }) => (next === null ? rest : { ...rest, [parentChatId]: next }));
  }

  function open() {
    setOpen(latestOpenOf(sideChats)?.id ?? NEW_SIDE_CHAT);
  }

  async function create(): Promise<Chat | null> {
    if (!parentChatId) return null;
    const created = await api.createSideChat(parentChatId);
    remember(created);
    return created;
  }

  async function close() {
    const closing = activeSideChat;
    setOpen(null);
    if (!closing || closing.state === "done") return;
    try {
      remember(await api.closeSideChat(closing.id));
    } catch (error) {
      onErrorRef.current(String(error));
    }
  }

  return {
    sideChats,
    activeSideChat,
    isOpen: openSideChat !== undefined,
    open,
    create,
    close,
    show: (sideChatId: string) => setOpen(sideChatId),
    startNew: () => setOpen(NEW_SIDE_CHAT),
  };
}

export type SideChats = ReturnType<typeof useSideChats>;
