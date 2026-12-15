import { useState, type ReactNode } from "react";
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { ScrollView } from "react-native-gesture-handler";

interface FadedScrollerProps {
  background: string;
  contentStyle?: StyleProp<ViewStyle>;
  label: string;
  children: ReactNode;
}

const FADE_WIDTH = 40;
const EDGE_TOLERANCE = 3;

function fadeTo(direction: "left" | "right", background: string): ViewStyle {
  return { experimental_backgroundImage: `linear-gradient(to ${direction}, ${background}00, ${background})` };
}

export function FadedScroller({ background, contentStyle, label, children }: FadedScrollerProps) {
  const [width, setWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [isAtStart, setIsAtStart] = useState(true);
  const [isAtEnd, setIsAtEnd] = useState(false);
  const isOverflowing = width > 0 && contentWidth > width + EDGE_TOLERANCE;

  function trackEdges({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    setIsAtStart(contentOffset.x <= EDGE_TOLERANCE);
    setIsAtEnd(contentSize.width - layoutMeasurement.width - contentOffset.x <= EDGE_TOLERANCE);
  }

  return (
    <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        scrollEnabled={isOverflowing}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        overScrollMode="never"
        bounces={false}
        contentContainerStyle={[{ minWidth: width }, contentStyle]}
        onContentSizeChange={setContentWidth}
        onScroll={trackEdges}
        scrollEventThrottle={32}
        accessibilityLabel={label}
      >
        {children}
      </ScrollView>
      {isOverflowing && !isAtStart && (
        <View style={[styles.fade, styles.start, fadeTo("left", background)]} pointerEvents="none" />
      )}
      {isOverflowing && !isAtEnd && (
        <View style={[styles.fade, styles.end, fadeTo("right", background)]} pointerEvents="none" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", top: 0, bottom: 0, width: FADE_WIDTH },
  start: { left: 0 },
  end: { right: 0 },
});
