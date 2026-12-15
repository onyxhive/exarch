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

export interface HomeView {
  readonly filter: SectionId | null;
  readonly shownInFull: ReadonlySet<SectionId>;
  readonly skips: ReadonlyMap<string, number>;
  readonly openRequest: string | null;
}

export type HomeRow =
  | { readonly kind: "heading"; readonly key: string; readonly title: string; readonly skippable: Chat | null }
  | { readonly kind: "requests"; readonly key: string; readonly chats: readonly Chat[] }
  | { readonly kind: "request"; readonly key: string; readonly chat: Chat; readonly isOpen: boolean }
  | { readonly kind: "gap"; readonly key: string }
  | { readonly kind: "chat"; readonly key: string; readonly sectionId: SectionId; readonly chat: Chat }
  | {
      readonly kind: "more";
      readonly key: string;
      readonly sectionId: SectionId;
      readonly title: string;
      readonly count: number;
    }
  | { readonly kind: "pending"; readonly key: string; readonly title: string };

export const FIRST_REQUEST = "first";

export const FULL_HOME: HomeView = {
  filter: null,
  shownInFull: new Set(),
  skips: new Map(),
  openRequest: FIRST_REQUEST,
};

const BLOCKED_STATES: readonly TaskStatus[] = ["permission", "question"];
const ROW_LIMITS: Record<SectionId, number> = { waiting: 5, running: Infinity, failed: 3, done: 5 };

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

export function lastSkippedLast(blocked: readonly Chat[], skips: ReadonlyMap<string, number>): Chat[] {
  return [...blocked].sort((first, second) => (skips.get(first.id) ?? 0) - (skips.get(second.id) ?? 0));
}

function requestRows(blocked: readonly Chat[], view: HomeView): HomeRow[] {
  if (blocked.length === 0) return [];
  if (view.filter === null) return [{ kind: "requests", key: "requests", chats: blocked }];
  const openId = view.openRequest === FIRST_REQUEST ? blocked[0].id : view.openRequest;
  return blocked.map((chat) => ({ kind: "request", key: `request:${chat.id}`, chat, isOpen: chat.id === openId }));
}

function sectionRows(section: HomeSection, view: HomeView): HomeRow[] {
  const blocked = lastSkippedLast(section.chats.filter(isBlocked), view.skips);
  const others = section.chats.filter((chat) => !isBlocked(chat));
  const isFull = view.filter !== null || view.shownInFull.has(section.id);
  const shown = isFull ? others : others.slice(0, ROW_LIMITS[section.id]);
  const isCut = !isFull && (others.length > shown.length || section.hasMore);
  const { id, title, count } = section;
  const skippable = blocked.length > 1 ? blocked[0] : null;
  const rows: HomeRow[] = requestRows(blocked, view);
  if (blocked.length > 0 && shown.length > 0) rows.push({ kind: "gap", key: "gap" });
  rows.push(
    ...shown.map((chat): HomeRow => ({ kind: "chat", key: chat.id, sectionId: section.id, chat })),
  );
  if (isCut) rows.push({ kind: "more", key: `more:${id}`, sectionId: id, title, count });
  if (section.chats.length === 0) rows.push({ kind: "pending", key: `pending:${id}`, title });
  if (view.filter !== null) return rows;
  return [{ kind: "heading", key: `heading:${id}`, title, skippable }, ...rows];
}

export function homeRows(sections: readonly HomeSection[], view: HomeView): HomeRow[] {
  const shown = view.filter === null ? sections : sections.filter((section) => section.id === view.filter);
  return shown.flatMap((section) => sectionRows(section, view));
}

function isSameValue(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (!Array.isArray(first) || !Array.isArray(second)) return false;
  return first.length === second.length && first.every((entry, index) => entry === second[index]);
}

function isSameRow(first: HomeRow, second: HomeRow): boolean {
  const fields = Object.keys(second) as (keyof HomeRow)[];
  return fields.length === Object.keys(first).length && fields.every((name) => isSameValue(first[name], second[name]));
}

export class StableHomeRows {
  private rowsByKey: ReadonlyMap<string, HomeRow> = new Map();

  rowsFor(sections: readonly HomeSection[], view: HomeView): HomeRow[] {
    const rows = homeRows(sections, view).map((row) => {
      const shown = this.rowsByKey.get(row.key);
      return shown && isSameRow(shown, row) ? shown : row;
    });
    this.rowsByKey = new Map(rows.map((row) => [row.key, row]));
    return rows;
  }
}
