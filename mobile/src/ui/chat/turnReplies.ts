import type { FeedItem } from "@desktop/types";

type AgentItem = Extract<FeedItem, { kind: "agent" }>;

export interface Reply {
  readonly itemId: string;
  readonly text: string;
  readonly happenedAt: number | null;
}

export interface TurnReplies {
  readonly beforeItem: ReadonlyMap<string, Reply>;
  readonly latest: Reply | null;
}

const PART_BREAK = "\n\n";

function replyOf(parts: readonly AgentItem[], canStillGrow: boolean): Reply | null {
  const written = parts.filter((part) => part.markdown.trim() !== "");
  const last = written.at(-1);
  const isStillWriting = canStillGrow && parts.some((part) => !part.isFinal);
  if (!last || isStillWriting) return null;
  const text = written.map((part) => part.markdown).join(PART_BREAK);
  return { itemId: last.id, text, happenedAt: last.happenedAt ?? null };
}

export function turnReplies(items: readonly FeedItem[], isTurnActive: boolean): TurnReplies {
  const beforeItem = new Map<string, Reply>();
  let parts: AgentItem[] = [];
  let hasTurnEnded = false;
  for (const item of items) {
    if (item.kind === "turnEnd") {
      hasTurnEnded = true;
      continue;
    }
    if (item.kind === "user" || hasTurnEnded) {
      const reply = replyOf(parts, isTurnActive && !hasTurnEnded);
      if (reply) beforeItem.set(item.id, reply);
      parts = [];
      hasTurnEnded = false;
    }
    if (item.kind === "agent") parts.push(item);
  }
  return { beforeItem, latest: isTurnActive ? null : replyOf(parts, isTurnActive) };
}
