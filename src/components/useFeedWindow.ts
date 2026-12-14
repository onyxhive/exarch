import { useLayoutEffect, useRef, useState, type RefObject } from "react";

const TAIL_BLOCKS = 60;
const REVEAL_BLOCKS = 60;
const REVEAL_MARGIN_PX = 800;

interface Keyed {
  key: string;
}

interface ScrollAnchor {
  scrollHeight: number;
  scrollTop: number;
}

export interface FeedWindow<T extends Keyed> {
  shown: T[];
  track: (element: HTMLElement, isFollowing: boolean) => void;
}

function windowStartOf(blocks: readonly Keyed[], pinnedKey: string | null): number {
  const pinned = pinnedKey === null ? -1 : blocks.findIndex((block) => block.key === pinnedKey);
  return pinned === -1 ? Math.max(0, blocks.length - TAIL_BLOCKS) : pinned;
}

export function useFeedWindow<T extends Keyed>(blocks: T[], scrollRef: RefObject<HTMLElement | null>): FeedWindow<T> {
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const anchor = useRef<ScrollAnchor | null>(null);
  const start = windowStartOf(blocks, pinnedKey);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || !anchor.current) return;
    element.scrollTop = anchor.current.scrollTop + element.scrollHeight - anchor.current.scrollHeight;
    anchor.current = null;
  }, [start, scrollRef]);

  function reveal(element: HTMLElement) {
    anchor.current = { scrollHeight: element.scrollHeight, scrollTop: element.scrollTop };
    setPinnedKey(blocks[Math.max(0, start - REVEAL_BLOCKS)].key);
  }

  function track(element: HTMLElement, isFollowing: boolean) {
    if (isFollowing) {
      if (pinnedKey !== null) setPinnedKey(null);
      return;
    }
    const isNearTop = element.scrollTop < REVEAL_MARGIN_PX;
    if (start > 0 && isNearTop && !anchor.current) return reveal(element);
    if (pinnedKey === null && blocks.length > 0) setPinnedKey(blocks[start].key);
  }

  return { shown: blocks.slice(start), track };
}
