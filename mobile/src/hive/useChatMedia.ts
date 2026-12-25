import { useEffect, useState } from "react";
import { File } from "expo-file-system";
import { mediaFailureText } from "@desktop/chatMedia";
import type { HiveClient } from "./client";
import { cacheKeyOf, useHiveStatus } from "./connections";
import { forgetMemoryWithHive } from "./deviceCache";
import { loadChatMediaFile } from "./mediaStore";
import { useSettledStatus } from "./useSettledStatus";

export interface ChatMediaPlace {
  readonly client: HiveClient;
  readonly chatId: string;
}

export type MediaLook =
  | { readonly kind: "loading" }
  | { readonly kind: "away" }
  | { readonly kind: "failed"; readonly text: string }
  | { readonly kind: "ready"; readonly uri: string; readonly isLatest: boolean };

interface Loaded {
  readonly uri: string | null;
  readonly isLatest: boolean;
  readonly problem: string | null;
}

export interface ChatMedia {
  readonly look: MediaLook;
  readonly retry: () => void;
  readonly reject: (failure: unknown) => void;
}

const NOTHING_LOADED: Loaded = { uri: null, isLatest: false, problem: null };
const filesSeen = new Map<string, string>();

forgetMemoryWithHive((isForgotten) => {
  [...filesSeen.keys()].filter(isForgotten).forEach((key) => filesSeen.delete(key));
});

function fileSeen(key: string): string | null {
  const uri = filesSeen.get(key);
  return uri !== undefined && new File(uri).exists ? uri : null;
}

function lookOf({ uri, isLatest, problem }: Loaded, isAway: boolean): MediaLook {
  if (uri !== null) return { kind: "ready", uri, isLatest: isLatest || isAway };
  if (isAway) return { kind: "away" };
  return problem === null ? { kind: "loading" } : { kind: "failed", text: problem };
}

export function useChatMedia({ client, chatId }: ChatMediaPlace, path: string, isWanted: boolean): ChatMedia {
  const status = useHiveStatus(client);
  const settled = useSettledStatus(client);
  const key = `${cacheKeyOf(client)}:media:${chatId}:${path}`;
  const [loaded, setLoaded] = useState<Loaded>(() => ({ ...NOTHING_LOADED, uri: fileSeen(key) }));
  const [attempt, setAttempt] = useState(0);
  const { isLatest } = loaded;

  useEffect(() => {
    if (!isWanted || isLatest || status !== "online") return;
    let isCurrent = true;
    loadChatMediaFile(client, chatId, path).then(
      (uri) => {
        filesSeen.set(key, uri);
        if (isCurrent) setLoaded({ uri, isLatest: true, problem: null });
      },
      (failure: unknown) => {
        const isFileAtFault = client.currentStatus() === "online";
        if (isCurrent && isFileAtFault) setLoaded((now) => ({ ...now, problem: mediaFailureText(failure) }));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [client, chatId, path, key, status, isWanted, isLatest, attempt]);

  return {
    look: lookOf(loaded, settled !== "online" && settled !== "connecting"),
    retry: () => {
      setLoaded(NOTHING_LOADED);
      setAttempt((count) => count + 1);
    },
    reject: (failure) => {
      filesSeen.delete(key);
      setLoaded({ ...NOTHING_LOADED, isLatest: true, problem: mediaFailureText(failure) });
    },
  };
}
