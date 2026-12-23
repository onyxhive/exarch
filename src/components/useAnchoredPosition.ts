import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

const EDGE_GAP_PX = 8;
const ANCHOR_GAP_PX = 6;

function positionBeside(anchor: DOMRect, width: string): CSSProperties {
  const left = `max(${EDGE_GAP_PX}px, min(${anchor.left}px, calc(100vw - ${width} - ${EDGE_GAP_PX}px)))`;
  const opensUp = anchor.top > window.innerHeight / 2;
  if (opensUp) {
    return {
      left,
      bottom: window.innerHeight - anchor.top + ANCHOR_GAP_PX,
      maxHeight: anchor.top - ANCHOR_GAP_PX - EDGE_GAP_PX,
      transformOrigin: "left bottom",
    };
  }
  return {
    left,
    top: anchor.bottom + ANCHOR_GAP_PX,
    maxHeight: window.innerHeight - anchor.bottom - ANCHOR_GAP_PX - EDGE_GAP_PX,
    transformOrigin: "left top",
  };
}

export function useAnchoredPosition(
  anchorRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  width: string,
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!isOpen) return;
    function place() {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (anchor) setStyle({ ...positionBeside(anchor, width), width });
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef, isOpen, width]);

  return isOpen ? style : undefined;
}

export const ANCHORED_POPOVER = [
  "surface-pop fixed z-50 flex flex-col overflow-hidden rounded-sidebar text-[13.5px] text-text",
  "transition-[opacity,scale] duration-200 ease-fluid starting:scale-94 starting:opacity-0",
  "motion-reduce:transition-opacity motion-reduce:starting:scale-100",
].join(" ");
