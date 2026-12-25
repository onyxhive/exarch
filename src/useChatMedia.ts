import { createContext, useContext, useEffect, useState, type RefObject } from "react";
import { api } from "./api";
import { forEachMediaPiece, mediaFailureText } from "./chatMedia";
import { useReconnections } from "./machines";

export type ChatMediaState =
  | { status: "waiting" }
  | { status: "loading"; percent: number | null; isRetry: boolean }
  | { status: "ready"; blob: Blob; url: string }
  | { status: "failed"; message: string };

export interface ChatMedia {
  media: ChatMediaState;
  retry: () => void;
  markBroken: () => void;
}

const FEED_SCROLLER = "[data-feed-scroller]";
const LOAD_AHEAD_MARGIN = "600px 0px";
const END_TOLERANCE_PX = 2;
const COMPLETE_PERCENT = 100;
const WAITING: ChatMediaState = { status: "waiting" };

export const ChatMediaContext = createContext<string | null>(null);

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function loadMediaBlob(
  chatId: string,
  path: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<Blob> {
  const parts: Blob[] = [];
  let mediaType = "";
  await forEachMediaPiece(
    (offset) => {
      signal.throwIfAborted();
      return api.loadChatMedia(chatId, path, offset);
    },
    (piece, offset) => {
      signal.throwIfAborted();
      const part = new Blob([bytesOf(piece.dataBase64)]);
      const percent = Math.floor(((offset + part.size) / piece.size) * COMPLETE_PERCENT);
      parts.push(part);
      mediaType = piece.mediaType;
      if (percent < COMPLETE_PERCENT) onProgress(percent);
    },
  );
  return new Blob(parts, { type: mediaType });
}

export function useChatMedia(path: string, isWanted: boolean): ChatMedia {
  const chatId = useContext(ChatMediaContext);
  const reconnections = useReconnections();
  const [attempt, setAttempt] = useState(0);
  const [media, setMedia] = useState<ChatMediaState>(WAITING);

  useEffect(() => {
    if (!isWanted || chatId === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | null = null;
    setMedia((current) => ({ status: "loading", percent: null, isRetry: current.status === "failed" }));
    loadMediaBlob(chatId, path, signal, (percent) =>
      setMedia((current) => (current.status === "loading" ? { ...current, percent } : current)),
    ).then(
      (blob) => {
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        setMedia({ status: "ready", blob, url });
      },
      (error) => {
        if (!signal.aborted) setMedia({ status: "failed", message: mediaFailureText(error) });
      },
    );
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [chatId, path, isWanted, attempt]);

  function retry() {
    setAttempt((current) => current + 1);
  }

  useEffect(() => {
    if (media.status === "failed") retry();
  }, [reconnections]);

  function markBroken() {
    setMedia({ status: "failed", message: mediaFailureText(null) });
  }

  return { media, retry, markBroken };
}

export function useHasComeNear(ref: RefObject<HTMLElement | null>): boolean {
  const [hasComeNear, setHasComeNear] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || hasComeNear) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setHasComeNear(true);
      },
      { root: element.closest(FEED_SCROLLER), rootMargin: LOAD_AHEAD_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, hasComeNear]);

  return hasComeNear;
}

function isScrolledToEnd(scroller: Element): boolean {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= END_TOLERANCE_PX;
}

export function useHeldScrollPlace(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current;
    const scroller = element?.closest(FEED_SCROLLER);
    if (!element || !scroller) return;
    let height = element.offsetHeight;
    const observer = new ResizeObserver(() => {
      const growth = element.offsetHeight - height;
      height = element.offsetHeight;
      const startsAboveView = element.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
      if (startsAboveView && !isScrolledToEnd(scroller)) scroller.scrollTop += growth;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
}
