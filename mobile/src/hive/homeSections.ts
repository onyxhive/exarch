import type { Chat, TaskStatus } from "@desktop/types";
import { STATUS_GROUPS } from "../../../src/status.ts";
import { hasMorePages, SECTION_IDS, sectionCount, type Board, type SectionId } from "./board.ts";

export interface HomeSection {
  readonly id: SectionId;
  readonly title: string;
  readonly count: number;
  readonly chats: readonly Chat[];
  readonly isExpanded: boolean;
  readonly hasMore: boolean;
}

export type HomeRow =
  | { readonly kind: "section"; readonly key: string; readonly section: HomeSection }
  | { readonly kind: "chat"; readonly key: string; readonly sectionId: SectionId; readonly chat: Chat };

const BLOCKED_STATES: readonly TaskStatus[] = ["permission", "question"];

export function isBlocked(chat: Chat): boolean {
  return BLOCKED_STATES.includes(chat.state);
}

function blockedFirst(chats: readonly Chat[]): Chat[] {
  return [...chats.filter(isBlocked), ...chats.filter((chat) => !isBlocked(chat))];
}

function homeSection(board: Board, id: SectionId): HomeSection {
  const section = board.sections[id];
  return {
    id,
    title: STATUS_GROUPS.find((group) => group.id === id)?.title ?? "",
    count: sectionCount(board, id),
    chats: id === "waiting" ? blockedFirst(section.chats) : section.chats,
    isExpanded: section.isExpanded,
    hasMore: hasMorePages(section),
  };
}

export function homeSections(board: Board): HomeSection[] {
  return SECTION_IDS.map((id) => homeSection(board, id)).filter(({ count, chats }) => count > 0 || chats.length > 0);
}

export function homeRows(sections: readonly HomeSection[], filter: SectionId | null): HomeRow[] {
  const shown = filter === null ? sections : sections.filter((section) => section.id === filter);
  return shown.flatMap((section): HomeRow[] => [
    { kind: "section", key: `section:${section.id}`, section },
    ...(filter !== null || section.isExpanded ? section.chats : []).map(
      (chat): HomeRow => ({ kind: "chat", key: chat.id, sectionId: section.id, chat }),
    ),
  ]);
}
