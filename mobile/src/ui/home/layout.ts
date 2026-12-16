import { useSafeAreaInsets } from "react-native-safe-area-context";
import { space } from "@/ui/theme";

export const CHROME_FONT_SCALE = 1.4;
export const DOCK_HEIGHT = 62;
export const GLYPH_COLUMN = 32;
export const FIXED_ROWS = { disabled: true };

const LIST_END_GAP = 24;

export function useDockLayout() {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, space.md);
  const clearance = bottom + DOCK_HEIGHT;
  return { bottom, clearance, undoBottom: clearance + space.gutter, listPadding: clearance + LIST_END_GAP };
}
