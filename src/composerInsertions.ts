import { useEffect, useRef } from "react";

const COMPOSER_INSERT = "exarch-composer-insert";

export type InsertionPlacement = "inline" | "block";

interface ComposerInsertion {
  draftKey: string;
  text: string;
  placement: InsertionPlacement;
}

function dispatchInsertion(insertion: ComposerInsertion) {
  window.dispatchEvent(new CustomEvent<ComposerInsertion>(COMPOSER_INSERT, { detail: insertion }));
}

export function insertIntoComposer(draftKey: string, text: string) {
  dispatchInsertion({ draftKey, text, placement: "inline" });
}

export function appendBlockToComposer(draftKey: string, text: string) {
  dispatchInsertion({ draftKey, text, placement: "block" });
}

export function focusComposer(draftKey: string) {
  dispatchInsertion({ draftKey, text: "", placement: "inline" });
}

export function withInsertion(current: string, inserted: string, placement: InsertionPlacement = "inline"): string {
  if (inserted === "") return current;
  if (placement === "block") return current.trim() === "" ? inserted : `${current.trimEnd()}\n\n${inserted}`;
  const separator = current === "" || /\s$/.test(current) ? "" : " ";
  return `${current}${separator}${inserted}`;
}

export function useComposerInsertions(draftKey: string, onInsert: (text: string, placement: InsertionPlacement) => void) {
  const onInsertRef = useRef(onInsert);
  onInsertRef.current = onInsert;

  useEffect(() => {
    const receive = (event: Event) => {
      const insertion = (event as CustomEvent<ComposerInsertion>).detail;
      if (insertion.draftKey === draftKey) onInsertRef.current(insertion.text, insertion.placement);
    };
    window.addEventListener(COMPOSER_INSERT, receive);
    return () => window.removeEventListener(COMPOSER_INSERT, receive);
  }, [draftKey]);
}
