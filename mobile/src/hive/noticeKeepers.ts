import { CHAT_UPDATED } from "@desktop/agentEvents";
import { WORKSPACES_UPDATED } from "@desktop/workspaceEvents";
import { isGuessedChat } from "./chatStateChange";
import { cacheKeyOf, openConnection, type HiveConnection } from "./connections";
import { runWhenIdleAfter } from "./idle";
import { noticeChats, refreshedNotices } from "./noticeRefresh";
import { hasUnnamedChats, isNoticeChat } from "./notices";
import { changeNotices, markMachineAnswered, savedNotices } from "./noticeShelf";
import { NoticeUpdates, type ChatUpdate } from "./noticeUpdates";
import { OneAtATime } from "./oneAtATime";
import type { SavedHive } from "./savedHives";
import { knownWorkspaces, loadWorkspaces } from "./workspaceList";

type UpdateListener = (update: ChatUpdate) => void;

const HOME_FIRST_MS = 1500;
const stopByConnection = new Map<string, () => void>();

function onChatUpdate({ client }: HiveConnection, listener: UpdateListener): () => void {
  return client.on(CHAT_UPDATED, (chat) => {
    if (isNoticeChat(chat)) listener({ chat, isGuess: isGuessedChat(chat) });
  });
}

async function refreshChats(connection: HiveConnection): Promise<void> {
  const liveMeanwhile: ChatUpdate[] = [];
  const stopListening = onChatUpdate(connection, (update) => liveMeanwhile.push(update));
  try {
    const chats = await noticeChats(connection.client);
    changeNotices(cacheKeyOf(connection.client), (current) => refreshedNotices(current, chats, liveMeanwhile));
  } finally {
    stopListening();
  }
}

function lacksNames(cacheKey: string): boolean {
  const notices = savedNotices().get(cacheKey);
  return notices !== undefined && hasUnnamedChats(notices, knownWorkspaces(cacheKey));
}

function keepNoticesLive(connection: HiveConnection): () => void {
  const { client } = connection;
  const cacheKey = cacheKeyOf(client);
  const updates = new NoticeUpdates();
  let areNamesOld = false;
  let stopWaiting = () => {};

  async function refresh() {
    try {
      await refreshChats(connection);
    } finally {
      markMachineAnswered(cacheKey);
    }
    if (!areNamesOld && !lacksNames(cacheKey)) return;
    areNamesOld = false;
    await loadWorkspaces(connection);
  }

  const refreshes = new OneAtATime(refresh);

  function refreshSoon() {
    stopWaiting();
    const status = client.currentStatus();
    if (status === "online") stopWaiting = runWhenIdleAfter(HOME_FIRST_MS, () => void refreshes.run());
    else if (status !== "connecting") markMachineAnswered(cacheKey);
  }

  const stops = [
    onChatUpdate(connection, (update) => changeNotices(cacheKey, (current) => updates.appliedTo(current, update))),
    client.on(WORKSPACES_UPDATED, () => {
      areNamesOld = true;
      refreshSoon();
    }),
    client.onStatusChange(refreshSoon),
  ];
  refreshSoon();
  return () => {
    stopWaiting();
    stops.forEach((stop) => stop());
  };
}

export function keepNoticesOf(hives: readonly SavedHive[]): void {
  const connections = hives.map(openConnection);
  const keptIds = new Set(connections.map(({ connectionId }) => connectionId));
  [...stopByConnection]
    .filter(([connectionId]) => !keptIds.has(connectionId))
    .forEach(([connectionId, stop]) => {
      stop();
      stopByConnection.delete(connectionId);
    });
  connections
    .filter(({ connectionId }) => !stopByConnection.has(connectionId))
    .forEach((connection) => stopByConnection.set(connection.connectionId, keepNoticesLive(connection)));
}
