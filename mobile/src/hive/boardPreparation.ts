import type { Chat } from "@desktop/types";
import {
  ACTIVE_SECTION_IDS,
  FINISHED_PAGE_LIMIT,
  statesOf,
  withChatUpdate,
  withCounts,
  withFirstPage,
  withSectionLoaded,
  type Board,
  type SectionId,
} from "./board.ts";
import {
  hasActiveSectionsInSync,
  unloadedExpandedSections,
  withChanges,
  withCountedSectionsExpanded,
  type BoardSnapshot,
} from "./boardCache.ts";
import { changedChats, chatsPage, countsIn, everyChatIn } from "./boardCalls.ts";
import type { ChatCaller } from "./singleChat.ts";

const HOME_FIRST_MS = 1500;
const PREPARE_AGAIN_AFTER_MS = 60_000;
const PREPARED_PER_MACHINE = 5;

export function preparationDelay(preparedAt: number | null, now: number): number {
  if (preparedAt === null) return HOME_FIRST_MS;
  return Math.max(HOME_FIRST_MS, preparedAt + PREPARE_AGAIN_AFTER_MS - now);
}

export function workspacesToPrepare(workspaceIds: readonly string[], openId: string | null): string[] {
  const openIndex = Math.max(0, workspaceIds.indexOf(openId ?? ""));
  return workspaceIds
    .map((id, index) => ({ id, steps: Math.abs(index - openIndex) }))
    .sort((first, second) => first.steps - second.steps)
    .slice(0, PREPARED_PER_MACHINE)
    .map(({ id }) => id);
}

async function withActiveSections(caller: ChatCaller, board: Board): Promise<Board> {
  let loaded = board;
  for (const id of ACTIVE_SECTION_IDS) {
    loaded = withSectionLoaded(loaded, id, await everyChatIn(caller, board.scope, statesOf(id)));
  }
  return loaded;
}

async function withFirstPages(caller: ChatCaller, board: Board, ids: readonly SectionId[]): Promise<Board> {
  let loaded = board;
  for (const id of ids) {
    const request = { scope: board.scope, states: statesOf(id), cursor: null, limit: FINISHED_PAGE_LIMIT };
    loaded = withFirstPage(loaded, id, await chatsPage(caller, request));
  }
  return loaded;
}

export async function preparedSnapshot(
  caller: ChatCaller,
  saved: BoardSnapshot,
  liveMeanwhile: readonly Chat[],
): Promise<BoardSnapshot> {
  const { scope } = saved.board;
  const changes = await changedChats(caller, scope, saved.syncedAt ?? 0);
  const counted = withCounts(withChanges(saved.board, changes.chats), await countsIn(caller, scope));
  const isCaughtUp = changes.isComplete && hasActiveSectionsInSync(counted);
  const active = isCaughtUp ? counted : await withActiveSections(caller, counted);
  const expanded = withCountedSectionsExpanded(active);
  const empty = unloadedExpandedSections(expanded).filter((id) => expanded.sections[id].chats.length === 0);
  const board = await withFirstPages(caller, expanded, empty);
  return { board: liveMeanwhile.reduce(withChatUpdate, board), syncedAt: changes.asOf };
}
