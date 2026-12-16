import { useCallback, type RefObject } from "react";
import { LayoutAnimation } from "react-native";
import type { FlashListRef } from "@shopify/flash-list";
import { useReducedMotion } from "react-native-reanimated";
import { motion } from "@/ui/theme";

const ROWS_MOVING_UP = {
  duration: motion.durations.reorder,
  update: { type: LayoutAnimation.Types.easeInEaseOut },
};

export function useMovingRows<T>(list: RefObject<FlashListRef<T> | null>): () => void {
  const isReduced = useReducedMotion();

  return useCallback(() => {
    if (isReduced) return;
    list.current?.prepareForLayoutAnimationRender();
    LayoutAnimation.configureNext(ROWS_MOVING_UP);
  }, [isReduced, list]);
}
