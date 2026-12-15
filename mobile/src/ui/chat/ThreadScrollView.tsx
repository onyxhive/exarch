import { createContext, forwardRef, useCallback, useContext } from "react";
import type { LayoutChangeEvent, ScrollViewProps } from "react-native";
import Animated, { useEvent } from "react-native-reanimated";
import { KeyboardChatScrollView, type KeyboardChatScrollViewRef } from "react-native-keyboard-controller";
import { SlideContext } from "../slideContext";
import type { ThreadScroller } from "./useThreadScroll";

export const ThreadScrollerContext = createContext<ThreadScroller | null>(null);

const DRAG_START_ONLY = ["onScrollBeginDrag"];

function useThreadScroller(): ThreadScroller {
  const scroller = useContext(ThreadScrollerContext);
  if (!scroller) throw new Error("The thread needs its scroller");
  return scroller;
}

export const ThreadScrollView = forwardRef<KeyboardChatScrollViewRef, ScrollViewProps>(function ThreadScrollView(
  { onContentSizeChange, onLayout, ...rest },
  ref,
) {
  const thread = useThreadScroller();
  const { scroller, holdFromDrag } = thread;
  const isListScrolling = useContext(SlideContext)?.isListScrolling;
  const onScrollBeginDrag = useEvent(() => {
    "worklet";
    isListScrolling?.set(true);
    holdFromDrag();
  }, DRAG_START_ONLY) as unknown as ScrollViewProps["onScrollBeginDrag"];

  const attach = useCallback(
    (node: KeyboardChatScrollViewRef | null) => {
      scroller(node as unknown as Animated.ScrollView);
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref, scroller],
  );

  return (
    <KeyboardChatScrollView
      {...rest}
      ref={attach}
      keyboardLiftBehavior="never"
      offset={thread.keyboardOffset}
      extraContentPadding={thread.padding}
      onScrollBeginDrag={onScrollBeginDrag}
      onContentSizeChange={(width, height) => {
        thread.onContentSizeChange(width, height);
        onContentSizeChange?.(width, height);
      }}
      onLayout={(event: LayoutChangeEvent) => {
        thread.onLayout(event);
        onLayout?.(event);
      }}
    />
  );
});
