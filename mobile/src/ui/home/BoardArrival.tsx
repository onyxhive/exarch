import { useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { timings } from "@/ui/motion";

export type ArrivalSide = "below" | "above" | "still";

const TRAVEL: Record<ArrivalSide, number> = { below: 14, above: -14, still: 0 };
const FIRST_OPACITY = 0.4;

export function BoardArrival({ from, children }: { from: ArrivalSide; children: ReactNode }) {
  const away = useSharedValue(from === "still" ? 0 : 1);
  const travel = TRAVEL[from];

  useEffect(() => {
    away.set(withTiming(0, timings.settle));
  }, [away]);

  const arriving = useAnimatedStyle(() => ({
    opacity: 1 - away.get() * (1 - FIRST_OPACITY),
    transform: [{ translateY: away.get() * travel }],
  }));

  return <Animated.View style={[styles.board, arriving]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  board: { flex: 1 },
});
