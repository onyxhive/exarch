import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import { useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { chatSizes } from "./chatTheme";

export interface DockMotion {
  readonly foot: number;
  readonly lift: SharedValue<number>;
  readonly height: SharedValue<number>;
  readonly room: SharedValue<number>;
}

const CLOSED_HEIGHT = 62;

export function useFoot(): number {
  return Math.max(chatSizes.minFoot, useSafeAreaInsets().bottom);
}

export function useKeyboardLift(foot: number): SharedValue<number> {
  const keyboard = useReanimatedKeyboardAnimation();
  return useDerivedValue(() => Math.max(0, -keyboard.height.get() + chatSizes.dockGap - foot));
}

export function useDockMotion(): DockMotion {
  const foot = useFoot();
  const lift = useKeyboardLift(foot);
  const height = useSharedValue(CLOSED_HEIGHT);
  const room = useSharedValue(CLOSED_HEIGHT);
  return { foot, lift, height, room };
}
