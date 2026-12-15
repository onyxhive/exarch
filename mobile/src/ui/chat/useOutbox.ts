import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FeedItem, ImageAttachment } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { cacheKeyOf } from "@/hive/connections";
import { forgetCached, readCached, writeCached } from "@/hive/deviceCache";
import { deliveryOf, withoutOutgoing, withUnsent, type Outgoing } from "./outbox";
import { isSavedMessageList, UnsentShelf } from "./unsentShelf";

type Send = (text: string, images: readonly ImageAttachment[]) => Promise<void>;

const NOTHING_POSTED: readonly Outgoing[] = [];
const launchedAt = Date.now();
let sentCount = 0;

const shelf = new UnsentShelf({
  read: (key) => readCached(key, isSavedMessageList),
  write: (key, messages) => writeCached(key, JSON.stringify(messages)),
  forget: forgetCached,
});

function nextId(): string {
  sentCount += 1;
  return `out:${launchedAt}:${sentCount}`;
}

export function outboxKey(client: HiveClient, chatId: string): string {
  return `${cacheKeyOf(client)}:unsent:${chatId}`;
}

export function keepUnsent(key: string, text: string, images: readonly ImageAttachment[]): void {
  shelf.keep(key, { id: nextId(), text, images, isFailed: true, knownIds: new Set() });
}

export function useOutbox(key: string, items: readonly FeedItem[], send: Send) {
  const [posted, setPosted] = useState(NOTHING_POSTED);
  const unsent = useSyncExternalStore(shelf.subscribe, () => shelf.messagesIn(key));
  const latestItems = useRef(items);
  const sent = useMemo(() => withUnsent(posted, unsent), [posted, unsent]);
  const delivery = useMemo(() => deliveryOf(sent, items), [sent, items]);
  const { waiting } = delivery;

  useEffect(() => {
    latestItems.current = items;
  }, [items]);

  useEffect(() => {
    const delivered = unsent.filter((outgoing) => !waiting.includes(outgoing));
    delivered.forEach(({ id }) => shelf.discard(key, id));
  }, [key, unsent, waiting]);

  const post = useCallback(
    (text: string, images: readonly ImageAttachment[]) => {
      const knownIds = new Set(latestItems.current.map((item) => item.id));
      const outgoing: Outgoing = { id: nextId(), text, images, isFailed: false, knownIds };
      setPosted((current) => [...current, outgoing]);
      send(text, images).catch(() => shelf.keep(key, outgoing));
    },
    [key, send],
  );

  const discard = useCallback(
    (id: string) => {
      setPosted((current) => withoutOutgoing(current, id));
      shelf.discard(key, id);
    },
    [key],
  );

  const retry = useCallback(
    (id: string) => {
      const failed = shelf.messagesIn(key).find((outgoing) => outgoing.id === id);
      if (!failed) return;
      discard(id);
      post(failed.text, failed.images);
    },
    [key, discard, post],
  );

  return { delivery, post, retry, discard };
}
