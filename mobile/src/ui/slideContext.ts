import { createContext, use, useEffect } from "react";
import { Platform } from "react-native";
import type { SharedValue } from "react-native-reanimated";

export interface Slide {
  readonly offset: SharedValue<number>;
  readonly holds: SharedValue<number>;
  readonly isListScrolling: SharedValue<boolean>;
}

export const SLIDES_AWAY = Platform.OS === "android";

export const SlideContext = createContext<Slide | null>(null);

function oneMore(holds: number): number {
  "worklet";
  return holds + 1;
}

function oneLess(holds: number): number {
  "worklet";
  return holds - 1;
}

export function useHoldSlide(isHeld: boolean): void {
  const holds = use(SlideContext)?.holds;

  useEffect(() => {
    if (!isHeld || !holds) return;
    holds.modify(oneMore);
    return () => holds.modify(oneLess);
  }, [isHeld, holds]);
}
