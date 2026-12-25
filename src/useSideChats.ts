import { useEffect, useRef, useState } from "react";
import { SIDE_CHAT_UPDATED } from "./agentEvents";
import { api } from "./api";
import { listen } from "./backend";
import { onLeavingMachine } from "./machines";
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
  const sideChatsByParentRef = useRef(sideChatsByParent);
  sideChatsByParentRef.current = sideChatsByParent;
  const openByParentRef = useRef(openByParent);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  function remember(updated: Chat) {
    const parentId = updated.parentChatId;
    if (!parentId) return;
    setSideChatsByParent((current) => ({ ...current, [parentId]: withUpdated(current[parentId] ?? [], updated) }));
  }

  function end(sideChat: Chat | undefined) {
    if (!sideChat || sideChat.state === "done") return;
    api.closeSideChat(sideChat.id).then(remember, (error) => onErrorRef.current(String(error)));
  }

  function setOpenFor(parentId: string, next: OpenSideChat | null) {
    const { [parentId]: _closed, ...rest } = openByParentRef.current;
    openByParentRef.current = next === null ? rest : { ...rest, [parentId]: next };
    setOpenByParent(openByParentRef.current);
  }

  function closeOpenOf(parentId: string) {
    const openId = openByParentRef.current[parentId];
    if (openId === undefined) return;
    setOpenFor(parentId, null);
    end(sideChatsByParentRef.current[parentId]?.find((sideChat) => sideChat.id === openId));
  }

  function closeEveryOpen() {
    Object.keys(openByParentRef.current).forEach(closeOpenOf);
  }

  useEffect(() => {
    const subscription = listen<Chat>(SIDE_CHAT_UPDATED, ({ payload }) => remember(payload));
    const stopWatchingLeave = onLeavingMachine(closeEveryOpen);
    return () => {
      stopWatchingLeave();
      void subscription.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    if (!parentChatId) return;
    api.listSideChats(parentChatId).then(
      (listed) => setSideChatsByParent((current) => ({ ...current, [parentChatId]: listed })),
      (error) => onErrorRef.current(String(error)),
    );
    return () => closeOpenOf(parentChatId);
  }, [parentChatId]);

  const sideChats = parentChatId ? (sideChatsByParent[parentChatId] ?? []) : [];
  const openSideChat = parentChatId ? openByParent[parentChatId] : undefined;
  const activeSideChat = sideChats.find((sideChat) => sideChat.id === openSideChat) ?? null;

  function setOpen(next: OpenSideChat | null) {
    if (parentChatId) setOpenFor(parentChatId, next);
  }

  async function create(): Promise<Chat | null> {
    if (!parentChatId) return null;
    const created = await api.createSideChat(parentChatId);
    remember(created);
    return created;
  }

  return {
    sideChats,
    activeSideChat,
    isOpen: openSideChat !== undefined,
    open: () => setOpen(latestOpenOf(sideChats)?.id ?? NEW_SIDE_CHAT),
    create,
    discard: end,
    close: () => {
      if (parentChatId) closeOpenOf(parentChatId);
    },
    show: (sideChatId: string) => setOpen(sideChatId),
    startNew: () => setOpen(NEW_SIDE_CHAT),
  };
}

export type SideChats = ReturnType<typeof useSideChats>;
