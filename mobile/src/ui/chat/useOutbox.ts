import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FeedItem, ImageAttachment } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { cacheKeyOf } from "@/hive/connections";
import { deliveryOf, withFailure, withoutOutgoing, type Outgoing } from "./outbox";

type Send = (text: string, images: readonly ImageAttachment[]) => Promise<void>;

const unsentByChat = new Map<string, readonly Outgoing[]>();
let sentCount = 0;

function nextId(): string {
  sentCount += 1;
  return `out:${sentCount}`;
}

export function outboxKey(client: HiveClient, chatId: string): string {
  return `${cacheKeyOf(client)}:${chatId}`;
}

export function keepUnsent(key: string, text: string, images: readonly ImageAttachment[]): void {
  unsentByChat.set(key, [{ id: nextId(), text, images, isFailed: true, knownIds: new Set() }]);
}

export function useOutbox(key: string, items: readonly FeedItem[], send: Send) {
  const [sent, setSent] = useState<readonly Outgoing[]>(() => unsentByChat.get(key) ?? []);
  const latestItems = useRef(items);
  const delivery = useMemo(() => deliveryOf(sent, items), [sent, items]);
  const { waiting } = delivery;

  useEffect(() => {
    latestItems.current = items;
  }, [items]);

  useEffect(() => {
    const failed = waiting.filter((outgoing) => outgoing.isFailed);
    if (failed.length > 0) unsentByChat.set(key, failed);
    else unsentByChat.delete(key);
  }, [key, waiting]);

  const post = useCallback(
    (text: string, images: readonly ImageAttachment[]) => {
      const id = nextId();
      const knownIds = new Set(latestItems.current.map((item) => item.id));
      setSent((current) => [...current, { id, text, images, isFailed: false, knownIds }]);
      send(text, images).catch(() => setSent((current) => withFailure(current, id)));
    },
    [send],
  );

  const discard = useCallback((id: string) => setSent((current) => withoutOutgoing(current, id)), []);

  const retry = useCallback(
    (id: string) => {
      const failed = sent.find((outgoing) => outgoing.id === id);
      if (!failed) return;
      discard(id);
      post(failed.text, failed.images);
    },
    [sent, discard, post],
  );

  return { delivery, post, retry, discard };
}
