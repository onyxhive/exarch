import { useCallback, useEffect, useState } from "react";
import type { Chat } from "@desktop/types";
import type { SectionId } from "@/hive/board";
import { FULL_HOME, type HomeView } from "@/hive/homeSections";
import { RecentMap } from "@/hive/recentMap";

const KEPT_VIEWS = { maxEntries: 12, maxBytes: Infinity };
const views = new RecentMap<HomeView>(KEPT_VIEWS);

export function useHomeView(boardKey: string) {
  const [view, setView] = useState<HomeView>(() => views.get(boardKey) ?? FULL_HOME);
  useEffect(() => views.keep({ key: boardKey, value: view, bytes: 0 }), [boardKey, view]);
  const skipCount = Math.max(0, ...view.skips.values());

  const toggleFilter = useCallback(
    (id: SectionId) => setView((current) => ({ ...current, filter: current.filter === id ? null : id })),
    [],
  );

  const showAll = useCallback(
    (id: SectionId) =>
      setView((current) => ({ ...current, shownInFull: new Set(current.shownInFull).add(id) })),
    [],
  );

  const skip = useCallback(
    (chat: Chat) =>
      setView((current) => ({
        ...current,
        skips: new Map(current.skips).set(chat.id, Math.max(0, ...current.skips.values()) + 1),
      })),
    [],
  );

  const toggleRequest = useCallback(
    (chat: Chat, isOpen: boolean) => setView((current) => ({ ...current, openRequest: isOpen ? null : chat.id })),
    [],
  );

  return { view, skipCount, toggleFilter, showAll, skip, toggleRequest };
}
