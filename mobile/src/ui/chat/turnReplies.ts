import type { FeedItem } from "@desktop/types";

type AgentItem = Extract<FeedItem, { kind: "agent" }>;

export interface Reply {
  readonly itemId: string;
  readonly text: string;
}

export interface TurnReplies {
  readonly beforeUser: ReadonlyMap<string, Reply>;
  readonly latest: Reply | null;
}

const PART_BREAK = "\n\n";

function replyOf(parts: readonly AgentItem[], isTurnActive: boolean): Reply | null {
  const written = parts.filter((part) => part.markdown.trim() !== "");
  const last = written.at(-1);
  const isStillWriting = isTurnActive && parts.some((part) => !part.isFinal);
  if (!last || isStillWriting) return null;
  return { itemId: last.id, text: written.map((part) => part.markdown).join(PART_BREAK) };
}

export function turnReplies(items: readonly FeedItem[], isTurnActive: boolean): TurnReplies {
  const beforeUser = new Map<string, Reply>();
  let parts: AgentItem[] = [];
  for (const item of items) {
    if (item.kind === "agent") parts.push(item);
    if (item.kind !== "user") continue;
    const reply = replyOf(parts, isTurnActive);
    if (reply) beforeUser.set(item.id, reply);
    parts = [];
  }
  return { beforeUser, latest: isTurnActive ? null : replyOf(parts, isTurnActive) };
}
