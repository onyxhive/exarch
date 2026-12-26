import { useState } from "react";
import { StyleSheet, Text, View, type TextStyle } from "react-native";
import { Image } from "expo-image";
import { mediaPathOf, UNSUPPORTED_FILE_TEXT } from "@desktop/chatMedia";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, radii, sizes, space, type } from "../theme";
import { chatSizes, chatType, tones } from "./chatTheme";
import { CodeBlock } from "./CodeBlock";
import { InlineText, openImage } from "./InlineText";
import type { Leaf, LeafContent, Marker, QuoteBar } from "./markdown/leaves";
import { MediaBlock } from "./MediaBlock";
import { SelectableText } from "./SelectableText";
import { TableBlock } from "./TableBlock";

const HEADING_STYLES = { 1: chatType.heading1, 2: chatType.heading2, 3: chatType.heading3 } as const;
const FIRST_RATIO = 16 / 10;
const BAR_INSET = 5;
const TICK_SIZE = 14;
const TICK_STROKE = 3;
const PHOTO_PRESSED_SCALE = 0.985;

function UnsupportedFile({ path, caption }: { path: string; caption: string }) {
  const name = caption.trim() || path.slice(path.lastIndexOf("/") + 1);
  return (
    <View
      style={[styles.imageLink, styles.unsupportedFile]}
      accessible
      accessibilityLabel={`${name}. ${UNSUPPORTED_FILE_TEXT}`}
    >
      <Icon name="file" color={colors.soft} />
      <View style={styles.unsupportedText}>
        <Text style={styles.unsupportedName} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.unsupportedNote}>{UNSUPPORTED_FILE_TEXT}</Text>
      </View>
    </View>
  );
}

function ImageBlock({ src, alt }: { src: string; alt: string }) {
  const [ratio, setRatio] = useState(FIRST_RATIO);
  const localPath = mediaPathOf(src);
  if (localPath !== null) return <UnsupportedFile path={localPath} caption={alt} />;
  if (!src.startsWith("data:image/")) {
    return (
      <PressableScale
        style={styles.imageLink}
        color={colors.raised}
        pressedColor={colors.raisedPressed}
        onPress={() => openImage(src, alt)}
        accessibilityLabel={`Open image: ${alt || src}`}
      >
        <Icon name="image" color={colors.soft} />
        <Text style={styles.imageLabel} numberOfLines={2}>
          {alt || src}
        </Text>
      </PressableScale>
    );
  }
  return (
    <PressableScale
      style={styles.imageFrame}
      pressedScale={PHOTO_PRESSED_SCALE}
      onPress={() => openImage(src, alt)}
      accessibilityLabel={`Open image: ${alt || "picture"}`}
    >
      <Image
        source={src}
        style={{ aspectRatio: ratio }}
        contentFit="cover"
        onLoad={({ source }) => source.height > 0 && setRatio(source.width / source.height)}
      />
    </PressableScale>
  );
}

function LeafBody({ id, content, isSoft }: { id: string; content: LeafContent; isSoft: boolean }) {
  const soft: TextStyle | false = isSoft && styles.soft;
  switch (content.kind) {
    case "paragraph":
      return (
        <SelectableText style={[chatType.say, soft]}>
          <InlineText nodes={content.content} fontSize={chatType.say.fontSize} />
        </SelectableText>
      );
    case "heading": {
      const style = HEADING_STYLES[content.level];
      return (
        <SelectableText style={style} accessibilityRole="header">
          <InlineText nodes={content.content} fontSize={style.fontSize} />
        </SelectableText>
      );
    }
    case "code":
      return <CodeBlock language={content.language} source={content.source} lineCount={content.lineCount} />;
    case "table":
      return <TableBlock aligns={content.aligns} head={content.head} rows={content.rows} />;
    case "rule":
      return <View style={styles.rule} />;
    case "image":
      return <ImageBlock src={content.src} alt={content.alt} />;
    case "media":
      return <MediaBlock key={content.path} id={id} media={content} />;
  }
}

function MarkerView({ marker }: { marker: Marker }) {
  const { left } = marker;
  if (marker.kind === "number") return <Text style={[styles.number, { left }]}>{marker.value}</Text>;
  if (marker.kind === "bullet") return <View style={[styles.bullet, styles[marker.shape], { left: left + BAR_INSET }]} />;
  return (
    <View
      style={[styles.box, marker.isDone ? styles.boxDone : styles.boxOpen, { left }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={marker.isDone ? "Done" : "Not done"}
    >
      {marker.isDone && <Icon name="check" size={TICK_SIZE} strokeWidth={TICK_STROKE} color={colors.ink} />}
    </View>
  );
}

function BarView({ bar, gap }: { bar: QuoteBar; gap: number }) {
  const ends = { left: bar.left + 2, top: bar.isStart ? BAR_INSET : -gap, bottom: bar.isEnd ? BAR_INSET : 0 };
  return <View style={[styles.bar, ends]} />;
}

export function LeafView({ id, leaf, gap }: { id: string; leaf: Leaf; gap: number }) {
  const { content, inset, isWide, isSoft, markers, bars } = leaf;
  return (
    <View style={[{ paddingLeft: inset }, isWide && styles.wide]}>
      {bars.map((bar, index) => (
        <BarView key={index} bar={bar} gap={gap} />
      ))}
      {markers.map((marker, index) => (
        <MarkerView key={index} marker={marker} />
      ))}
      <LeafBody id={id} content={content} isSoft={isSoft} />
    </View>
  );
}

const styles = StyleSheet.create({
  soft: { color: colors.soft },
  wide: { marginHorizontal: -chatSizes.wideOutset },
  rule: { height: 1, backgroundColor: tones.rule },
  number: { position: "absolute", minWidth: 14, ...type.reading, color: colors.soft, fontWeight: "600", textAlign: "center" },
  bullet: { position: "absolute", top: 11, width: 5, height: 5 },
  dot: { borderRadius: radii.pill, backgroundColor: colors.soft },
  ring: { borderRadius: radii.pill, borderWidth: 1.5, borderColor: colors.soft },
  square: { borderRadius: 1, backgroundColor: colors.soft },
  box: {
    position: "absolute",
    top: 3,
    width: 21,
    height: 21,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
  },
  boxOpen: { borderWidth: 1.8, borderColor: tones.taskOutline },
  boxDone: { backgroundColor: tones.taskDone },
  bar: { position: "absolute", width: 3, borderRadius: 2, backgroundColor: tones.quoteBar },
  imageLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.card,
  },
  imageLabel: { flex: 1, ...type.body, color: colors.bright, fontWeight: "500" },
  unsupportedFile: { backgroundColor: colors.raised },
  unsupportedText: { flex: 1 },
  unsupportedName: { ...type.body, color: colors.bright, fontWeight: "500" },
  unsupportedNote: { ...type.label, color: colors.soft },
  imageFrame: { overflow: "hidden", borderRadius: radii.card },
});
