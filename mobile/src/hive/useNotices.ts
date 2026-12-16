import { useEffect, useMemo, useSyncExternalStore } from "react";
import { hiveCacheKey } from "./deviceCache";
import { keepNoticesOf } from "./noticeKeepers";
import { NEVER_LOADED, noticesAcross, type Notice } from "./notices";
import { hasNewNotices, isAwaitingFirstNotices, markListedSeen, savedNotices, subscribeToNotices } from "./noticeShelf";
import { useSavedHives } from "./savedHives";
import { useSavedWorkspaces } from "./workspaceList";

export type { Notice, NoticeReason } from "./notices";
export { markNoticeSeen } from "./noticeShelf";

export interface Notices {
  readonly notices: readonly Notice[];
  readonly isLoading: boolean;
  readonly hasNew: boolean;
  readonly markListedSeen: (listed: readonly Notice[]) => void;
}

export function useHasNewNotices(): boolean {
  const hives = useSavedHives();
  useEffect(() => keepNoticesOf(hives), [hives]);
  return useSyncExternalStore(subscribeToNotices, hasNewNotices);
}

export function useNotices(): Notices {
  const hives = useSavedHives();
  const hasNew = useHasNewNotices();
  const isLoading = useSyncExternalStore(subscribeToNotices, isAwaitingFirstNotices);
  const noticesByMachine = useSyncExternalStore(subscribeToNotices, savedNotices);
  const workspacesByMachine = useSavedWorkspaces();

  const notices = useMemo(
    () =>
      noticesAcross(
        hives.map((hive) => {
          const cacheKey = hiveCacheKey(hive);
          return {
            hiveId: hive.id,
            name: hive.name,
            notices: noticesByMachine.get(cacheKey) ?? NEVER_LOADED,
            workspaces: workspacesByMachine.get(cacheKey) ?? null,
          };
        }),
      ),
    [hives, noticesByMachine, workspacesByMachine],
  );

  return { notices, isLoading, hasNew, markListedSeen };
}
