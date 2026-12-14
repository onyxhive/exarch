import { useEffect, useRef, useState } from "react";
import { jumpStep, MISSING_MESSAGE_NOTE, type HistoryProgress } from "./messageJump";

const HIGHLIGHT_MS = 2000;
const NOTE_MS = 4000;

interface Identified {
  readonly id: string;
}

export interface MessageJumpInput {
  readonly lineId: string | undefined;
  readonly items: readonly Identified[];
  readonly history: HistoryProgress;
  readonly loadOlder: () => void;
  readonly reveal: (itemId: string) => void;
}

export interface MessageJump {
  readonly highlightedId: string | null;
  readonly note: string | null;
}

function useFleeting(durationMs: number) {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), durationMs);
    return () => clearTimeout(timer);
  }, [value, durationMs]);
  return [value, setValue] as const;
}

export function useMessageJump(input: MessageJumpInput): MessageJump {
  const { lineId, items, history } = input;
  const [isJumping, setIsJumping] = useState(lineId !== undefined);
  const [highlightedId, setHighlightedId] = useFleeting(HIGHLIGHT_MS);
  const [note, setNote] = useFleeting(NOTE_MS);
  const pagesLoaded = useRef(0);
  const actions = useRef(input);
  actions.current = input;
  const { isLoading, hasOlder } = history;

  useEffect(() => {
    if (!isJumping || lineId === undefined) return;
    const step = jumpStep({ lineId, items, pagesLoaded: pagesLoaded.current, history: { isLoading, hasOlder } });
    if (step.kind === "wait") return;
    if (step.kind === "loadOlder") {
      pagesLoaded.current += 1;
      actions.current.loadOlder();
      return;
    }
    setIsJumping(false);
    if (step.kind === "missing") {
      setNote(MISSING_MESSAGE_NOTE);
      return;
    }
    setHighlightedId(step.itemId);
    actions.current.reveal(step.itemId);
  }, [isJumping, lineId, items, isLoading, hasOlder, setHighlightedId, setNote]);

  return { highlightedId, note };
}
