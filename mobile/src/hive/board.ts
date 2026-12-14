import type { Chat, TaskStatus, Workspace } from "@desktop/types";
import { STATUS_GROUPS } from "../../../src/status.ts";

export type SectionId = "waiting" | "running" | "failed" | "done";

export interface Scope {
  workspaceId: string | null;
  projectId: string | null;
}

export type ChatCounts = Record<TaskStatus, number>;

export interface ChatPage {
  chats: Chat[];
  nextCursor: string | null;
}

export interface Section {
  chats: Chat[];
  nextCursor: string | null;
  isLoaded: boolean;
  isExpanded: boolean;
}

export interface Board {
  scope: Scope;
  sections: Record<SectionId, Section>;
  counts: ChatCounts;
}

type Sections = Record<SectionId, Section>;
type ChatOrder = (first: Chat, second: Chat) => number;

export const EVERYWHERE: Scope = { workspaceId: null, projectId: null };
export const SECTION_IDS: readonly SectionId[] = ["waiting", "running", "failed", "done"];
export const ACTIVE_SECTION_IDS: readonly SectionId[] = ["waiting", "running"];
export const FINISHED_SECTION_IDS: readonly SectionId[] = ["failed", "done"];
export const FINISHED_PAGE_LIMIT = 30;

const NO_COUNTS: ChatCounts = { permission: 0, question: 0, review: 0, running: 0, failed: 0, done: 0 };

function byLatestUserMessage(first: Chat, second: Chat): number {
  return second.lastUserMessageAt - first.lastUserMessageAt;
}

function byLatestActivity(first: Chat, second: Chat): number {
  if (first.updatedAt !== second.updatedAt) return second.updatedAt - first.updatedAt;
  if (first.id === second.id) return 0;
  return first.id < second.id ? 1 : -1;
}

function isActiveSection(id: SectionId): boolean {
  return ACTIVE_SECTION_IDS.includes(id);
}

function orderOf(id: SectionId): ChatOrder {
  return isActiveSection(id) ? byLatestUserMessage : byLatestActivity;
}

function sorted(id: SectionId, chats: Chat[]): Chat[] {
  return [...chats].sort(orderOf(id));
}

export function statesOf(id: SectionId): TaskStatus[] {
  return STATUS_GROUPS.find((group) => group.id === id)?.statuses ?? [];
}

export function sectionOf(state: TaskStatus): SectionId {
  return SECTION_IDS.find((id) => statesOf(id).includes(state)) ?? "waiting";
}

function unloadedSection(isExpanded: boolean): Section {
  return { chats: [], nextCursor: null, isLoaded: false, isExpanded };
}

export function emptyBoard(scope: Scope): Board {
  const sections = Object.fromEntries(
    SECTION_IDS.map((id) => [id, unloadedSection(isActiveSection(id))]),
  ) as Sections;
  return { scope, sections, counts: NO_COUNTS };
}

export function scopeKey(scope: Scope): string {
  return `${scope.workspaceId ?? ""}/${scope.projectId ?? ""}`;
}

export function scopeArgs(scope: Scope): Record<string, string | null> {
  return { workspaceId: scope.workspaceId, projectId: scope.projectId };
}

export function isInScope(chat: Chat, scope: Scope): boolean {
  if (scope.workspaceId !== null && chat.workspaceId !== scope.workspaceId) return false;
  return scope.projectId === null || chat.projectId === scope.projectId;
}

export function scopeWithin(scope: Scope, workspaces: Workspace[]): Scope {
  const workspace = workspaces.find((candidate) => candidate.id === scope.workspaceId);
  if (!workspace) return EVERYWHERE;
  if (workspace.projects.some((project) => project.id === scope.projectId)) return scope;
  return { workspaceId: workspace.id, projectId: null };
}

export function sectionCount(board: Board, id: SectionId): number {
  return statesOf(id).reduce((total, state) => total + board.counts[state], 0);
}

export function hasMorePages(section: Section): boolean {
  return section.isLoaded && section.nextCursor !== null;
}

function chatOf(board: Board, chatId: string): Chat | undefined {
  for (const id of SECTION_IDS) {
    const found = board.sections[id].chats.find((chat) => chat.id === chatId);
    if (found) return found;
  }
  return undefined;
}

export function isKnownChat(board: Board, chatId: string): boolean {
  return chatOf(board, chatId) !== undefined;
}

function withoutChats(sections: Sections, chatIds: Set<string>): Sections {
  const entries = SECTION_IDS.map((id) => {
    const section = sections[id];
    return [id, { ...section, chats: section.chats.filter((chat) => !chatIds.has(chat.id)) }];
  });
  return Object.fromEntries(entries) as Sections;
}

function withSection(board: Board, sections: Sections, id: SectionId, section: Section): Board {
  return { ...board, sections: { ...sections, [id]: section } };
}

export function withSectionLoaded(board: Board, id: SectionId, page: ChatPage): Board {
  const sections = withoutChats(board.sections, new Set(page.chats.map((chat) => chat.id)));
  const section = { ...sections[id], chats: sorted(id, page.chats), nextCursor: page.nextCursor, isLoaded: true };
  return withSection(board, sections, id, section);
}

export function withFirstPage(board: Board, id: SectionId, page: ChatPage): Board {
  const oldestOnPage = page.chats.at(-1);
  const hasOlderPages = page.nextCursor !== null && board.sections[id].isLoaded;
  if (!hasOlderPages || !oldestOnPage) return withSectionLoaded(board, id, page);
  const sections = withoutChats(board.sections, new Set(page.chats.map((chat) => chat.id)));
  const older = sections[id].chats.filter((chat) => orderOf(id)(chat, oldestOnPage) > 0);
  const nextCursor = older.length > 0 ? sections[id].nextCursor : page.nextCursor;
  const section = { ...sections[id], chats: sorted(id, [...page.chats, ...older]), nextCursor, isLoaded: true };
  return withSection(board, sections, id, section);
}

export function withPageAppended(board: Board, id: SectionId, page: ChatPage): Board {
  if (!board.sections[id].isLoaded) return board;
  const sections = withoutChats(board.sections, new Set(page.chats.map((chat) => chat.id)));
  const chats = sorted(id, [...sections[id].chats, ...page.chats]);
  return withSection(board, sections, id, { ...sections[id], chats, nextCursor: page.nextCursor });
}

export function withCounts(board: Board, counts: ChatCounts): Board {
  return { ...board, counts: { ...NO_COUNTS, ...counts } };
}

export function withExpanded(board: Board, id: SectionId, isExpanded: boolean): Board {
  return withSection(board, board.sections, id, { ...board.sections[id], isExpanded });
}

export function withCollapsedSectionsForgotten(board: Board): Board {
  const forgotten = FINISHED_SECTION_IDS.filter((id) => !board.sections[id].isExpanded);
  const sections = { ...board.sections };
  forgotten.forEach((id) => {
    sections[id] = unloadedSection(false);
  });
  return { ...board, sections };
}

function counted(counts: ChatCounts, state: TaskStatus, change: number): ChatCounts {
  return { ...counts, [state]: Math.max(0, counts[state] + change) };
}

function recounted(counts: ChatCounts, previous: Chat | undefined, updated: Chat | null): ChatCounts {
  if (previous && updated && previous.state === updated.state) return counts;
  const withoutPrevious = previous ? counted(counts, previous.state, -1) : counts;
  return updated ? counted(withoutPrevious, updated.state, 1) : withoutPrevious;
}

export function withChatUpdate(board: Board, chat: Chat): Board {
  const previous = chatOf(board, chat.id);
  const sections = previous ? withoutChats(board.sections, new Set([chat.id])) : board.sections;
  if (!isInScope(chat, board.scope)) {
    return previous ? { ...board, sections, counts: recounted(board.counts, previous, null) } : board;
  }
  const counts = recounted(board.counts, previous, chat);
  const target = sectionOf(chat.state);
  const section = sections[target];
  if (!section.isLoaded) return { ...board, sections, counts };
  const placed = { ...section, chats: sorted(target, [chat, ...section.chats]) };
  return { ...board, sections: { ...sections, [target]: placed }, counts };
}

export class LiveDuringLoads {
  private loadsInFlight = 0;
  private readonly latest = new Map<string, Chat>();

  begin(): void {
    this.loadsInFlight += 1;
  }

  end(): void {
    this.loadsInFlight = Math.max(0, this.loadsInFlight - 1);
    if (this.loadsInFlight === 0) this.latest.clear();
  }

  note(chat: Chat): void {
    if (this.loadsInFlight > 0) this.latest.set(chat.id, chat);
  }

  replayedOnto(board: Board): Board {
    return [...this.latest.values()].reduce(withChatUpdate, board);
  }
}
