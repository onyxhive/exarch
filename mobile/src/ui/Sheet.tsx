import {
  createContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { TrueSheet, type TrueSheetProps } from "@lodev09/react-native-true-sheet";
import { AwakeContext } from "@/hive/AwakeContext";
import { runWhenIdle } from "@/hive/idle";
import { Icon } from "./Icon";
import { PressableScale } from "./PressableScale";
import { useHoldSlide } from "./slideContext";
import { colors, radii, sizes, space, type } from "./theme";

interface SheetProps {
  title?: string;
  trailing?: ReactNode;
  isOpen: boolean;
  isKeptReady?: boolean;
  scrollableRef?: TrueSheetProps["scrollableRef"];
  onClose: () => void;
  children: ReactNode;
}

interface SheetOptionProps {
  label: string;
  description?: string;
  leading?: ReactNode;
  isSelected?: boolean;
  isDestructive?: boolean;
  onPress: () => void;
}

const SCREEN_FIRST_MS = 700;
const MAX_HEIGHT_RATIO = 0.8;
const GRABBER_AREA = 26;
const GRABBER_HEIGHT = 4;
const OPTION_HEIGHT = 54;
const OPTION_RADIUS = 18;
const SCRIM_OPACITY = 0.62;
const OPTION_PRESSED_SCALE = 1;
const FIT_CONTENT: TrueSheetProps["detents"] = ["auto"];
const GRABBER: TrueSheetProps["grabberOptions"] = {
  width: sizes.sheetHandle,
  height: GRABBER_HEIGHT,
  topMargin: (GRABBER_AREA - GRABBER_HEIGHT) / 2,
  color: colors.grabber,
};

export const SheetTopContext = createContext<RefObject<number> | null>(null);

function ignoreMissingView(): void {}

export function closeOpenSheets(): Promise<void> {
  return TrueSheet.dismissAll().catch(ignoreMissingView);
}

function scrollToTop(scroller: unknown): void {
  if (scroller instanceof Object && "scrollTo" in scroller && typeof scroller.scrollTo === "function") {
    scroller.scrollTo({ y: 0, animated: false });
  }
}

function useBuiltWhenIdle(isKeptReady: boolean): boolean {
  const [isBuilt, setIsBuilt] = useState(false);

  useEffect(() => {
    if (!isKeptReady) return;
    let stopWaiting = () => {};
    const waiting = setTimeout(() => {
      stopWaiting = runWhenIdle([() => setIsBuilt(true)]);
    }, SCREEN_FIRST_MS);
    return () => {
      clearTimeout(waiting);
      stopWaiting();
    };
  }, [isKeptReady]);

  return isKeptReady && isBuilt;
}

export function Sheet({
  title,
  trailing,
  isOpen,
  isKeptReady = false,
  scrollableRef,
  onClose,
  children,
}: SheetProps) {
  const { height } = useWindowDimensions();
  const isBuilt = useBuiltWhenIdle(isKeptReady);
  const isAwake = useDeferredValue(isOpen);
  const sheet = useRef<TrueSheet>(null);
  const top = useRef(0);
  useHoldSlide(isOpen);

  useLayoutEffect(() => {
    const presented = sheet.current;
    if (!isOpen || !presented) return;
    presented.present().catch(ignoreMissingView);
    return () => {
      presented.dismiss().catch(ignoreMissingView);
    };
  }, [isOpen]);

  function settleClosed() {
    scrollToTop(scrollableRef?.current);
    if (isOpen) onClose();
  }

  return (
    <TrueSheet
      ref={sheet}
      lazy={!isBuilt}
      detents={FIT_CONTENT}
      maxContentHeight={height * MAX_HEIGHT_RATIO}
      dismissThreshold="short"
      backgroundColor={colors.sheet}
      cornerRadius={radii.sheet}
      dimColor={colors.void}
      dimOpacity={SCRIM_OPACITY}
      grabberOptions={GRABBER}
      scrollableRef={scrollableRef}
      style={styles.content}
      header={
        <View style={styles.header}>
          {title ? (
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
          ) : null}
          {trailing}
        </View>
      }
      onPositionChange={(event) => {
        top.current = event.nativeEvent.position;
      }}
      onDidDismiss={settleClosed}
    >
      <AwakeContext value={isAwake}>
        <SheetTopContext value={top}>{children}</SheetTopContext>
      </AwakeContext>
    </TrueSheet>
  );
}

export function SheetOption({ label, description, leading, isSelected, isDestructive, onPress }: SheetOptionProps) {
  const isChoice = isSelected !== undefined;
  return (
    <PressableScale
      style={styles.option}
      color={isSelected ? colors.float : colors.sheet}
      pressedColor={colors.float}
      pressedScale={OPTION_PRESSED_SCALE}
      onPress={onPress}
      accessibilityRole={isChoice ? "radio" : "button"}
      accessibilityState={isChoice ? { checked: isSelected } : undefined}
    >
      {leading}
      <View style={styles.optionText}>
        <Text style={[styles.optionLabel, isDestructive && styles.destructive]}>{label}</Text>
        {description ? <Text style={styles.optionDescription}>{description}</Text> : null}
      </View>
      {isSelected && <Icon name="check" color={colors.bright} />}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { flexShrink: 1, paddingBottom: space.gutter },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.gutter,
    paddingTop: GRABBER_AREA,
    paddingLeft: sizes.sheetInset,
    paddingRight: space.md,
  },
  title: { flex: 1, paddingBottom: space.xs, ...type.sheetTitle, color: colors.bright },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    minHeight: OPTION_HEIGHT,
    marginHorizontal: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: OPTION_RADIUS,
  },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { ...type.action, color: colors.bright, fontWeight: "500" },
  destructive: { color: colors.destructive },
  optionDescription: { ...type.label, color: colors.soft },
});
