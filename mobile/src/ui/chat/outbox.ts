import type { FeedItem, ImageAttachment } from "@desktop/types";

export interface Outgoing {
  readonly id: string;
  readonly text: string;
  readonly images: readonly ImageAttachment[];
  readonly isFailed: boolean;
  readonly knownIds: ReadonlySet<string>;
}

export interface Delivery {
  readonly waiting: readonly Outgoing[];
  readonly rowKeys: ReadonlyMap<string, string>;
}

const NOTHING_SENT: Delivery = { waiting: [], rowKeys: new Map() };

type UserItem = Extract<FeedItem, { kind: "user" }>;

function arrivedSince(items: readonly FeedItem[], knownIds: ReadonlySet<string>): UserItem[] {
  const lastKnown = items.findLastIndex((item) => knownIds.has(item.id));
  return items.slice(lastKnown + 1).filter((item) => item.kind === "user");
}

export function deliveryOf(sent: readonly Outgoing[], items: readonly FeedItem[]): Delivery {
  if (sent.length === 0) return NOTHING_SENT;
  const rowKeys = new Map<string, string>();
  const waiting = sent.filter((outgoing) => {
    const arrived = arrivedSince(items, outgoing.knownIds).find(
      (item) => !rowKeys.has(item.id) && item.text.trim() === outgoing.text,
    );
    if (arrived) rowKeys.set(arrived.id, outgoing.id);
    return !arrived;
  });
  return { waiting, rowKeys };
}

export function withUnsent(posted: readonly Outgoing[], unsent: readonly Outgoing[]): Outgoing[] {
  const unsentById = new Map(unsent.map((outgoing) => [outgoing.id, outgoing]));
  const current = posted.map((outgoing) => unsentById.get(outgoing.id) ?? outgoing);
  return [...unsent.filter((outgoing) => !current.includes(outgoing)), ...current];
}

export function withoutOutgoing(sent: readonly Outgoing[], id: string): Outgoing[] {
  return sent.filter((outgoing) => outgoing.id !== id);
}
