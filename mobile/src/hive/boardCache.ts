import type { Chat } from "@desktop/types";
import {
  ACTIVE_SECTION_IDS,
  FINISHED_PAGE_LIMIT,
  FINISHED_SECTION_IDS,
  isKnownChat,
  sectionCount,
  withChatUpdate,
  withExpanded,
  type Board,
  type Section,
  type SectionId,
} from "./board.ts";

export const CHANGED_CHATS_COMMAND = "list_chats_changed";

export interface ChatChanges {
  readonly chats: Chat[];
  readonly asOf: number | null;
  readonly isComplete: boolean;
}

export interface BoardSnapshot {
  readonly board: Board;
  readonly syncedAt: number | null;
}

export const UNKNOWN_CHANGES: ChatChanges = { chats: [], asOf: null, isComplete: false };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSection(value: unknown): value is Section {
  if (!isRecord(value) || !Array.isArray(value.chats)) return false;
  return typeof value.isLoaded === "boolean" && typeof value.isExpanded === "boolean";
}

function isBoard(value: unknown): value is Board {
  if (!isRecord(value) || !isRecord(value.scope) || !isRecord(value.counts) || !isRecord(value.sections)) return false;
  const sections = value.sections;
  return [...ACTIVE_SECTION_IDS, ...FINISHED_SECTION_IDS].every((id) => isSection(sections[id]));
}

export function isBoardSnapshot(value: unknown): value is BoardSnapshot {
  if (!isRecord(value) || !isBoard(value.board)) return false;
  return value.syncedAt === null || typeof value.syncedAt === "number";
}

function savedFinishedSection(section: Section): Section {
  const chats = section.isExpanded ? section.chats.slice(0, FINISHED_PAGE_LIMIT) : [];
  return { chats, nextCursor: null, isLoaded: false, isExpanded: section.isExpanded };
}

export function savedBoard(board: Board): Board {
  const sections = { ...board.sections };
  FINISHED_SECTION_IDS.forEach((id) => {
    sections[id] = savedFinishedSection(board.sections[id]);
  });
  return { ...board, sections };
}

export function withChanges(board: Board, chats: readonly Chat[]): Board {
  return chats.reduce(withChatUpdate, board);
}

export function withUpdateWhileAway(board: Board, chat: Chat): Board {
  const updated = withChatUpdate(board, chat);
  if (updated === board || isKnownChat(board, chat.id)) return updated;
  return { ...updated, counts: board.counts };
}

export function withCountedSectionsExpanded(board: Board): Board {
  return FINISHED_SECTION_IDS.filter((id) => sectionCount(board, id) > 0).reduce(
    (expanded, id) => withExpanded(expanded, id, true),
    board,
  );
}

export function hasActiveSectionsInSync(board: Board): boolean {
  return ACTIVE_SECTION_IDS.every((id) => {
    const section = board.sections[id];
    return section.isLoaded && section.chats.length === sectionCount(board, id);
  });
}

export function unloadedExpandedSections(board: Board): SectionId[] {
  return FINISHED_SECTION_IDS.filter((id) => board.sections[id].isExpanded && !board.sections[id].isLoaded);
}
