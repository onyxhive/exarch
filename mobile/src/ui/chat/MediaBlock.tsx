import { useContext, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useIsFocused } from "expo-router";
import { useChatMedia, type ChatMediaPlace, type MediaLook } from "@/hive/useChatMedia";
import { Icon, type IconName } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, motion, radii, sizes, space, type } from "../theme";
import { useIsLivePreview } from "./livePreviews";
import type { MediaContent } from "./markdown/mediaPieces";
import { SandboxedPage } from "./SandboxedPage";
import { ChatImageSource } from "./UserBubble";
import { usePageHtml } from "./usePageHtml";
import { openPage, openPhoto, openVideo } from "./viewerShelf";

interface MediaBlockProps {
  id: string;
  media: MediaContent;
}

interface MediaProps extends MediaBlockProps {
  place: ChatMediaPlace;
}

const FIRST_RATIO = 16 / 10;
const NARROWEST_RATIO = 0.4;
const WIDEST_RATIO = 4;
const TALLEST_IMAGE = 420;
const PRESSED_SCALE = 0.985;
const PLAY_SIDE = 60;
const PLAY_ICON_SIZE = 28;
const PLAY_STROKE = 2.2;
const AWAY_TEXT = "Loads when the machine is back";
const RETRY_HINT = "Tap to try again";
const KIND_ICONS = { image: "image", video: "play", html: "file" } as const satisfies Record<string, IconName>;
const KIND_NAMES = { image: "Image", video: "Video", html: "Page" } as const;

const ratiosSeen = new Map<string, number>();

function nameOf({ caption, path }: MediaContent): string {
  return caption || path.slice(path.lastIndexOf("/") + 1);
}

function spokenName(media: MediaContent): string {
  return `${nameOf(media)}, ${KIND_NAMES[media.mediaKind]}`;
}

function spokenLook(media: MediaContent, look: MediaLook): string {
  switch (look.kind) {
    case "ready":
      return spokenName(media);
    case "loading":
      return `${spokenName(media)}, loading`;
    case "away":
      return `${spokenName(media)}. ${AWAY_TEXT}`;
    case "failed":
      return `${spokenName(media)}. ${look.text}. ${RETRY_HINT}`;
  }
}

function frameRatio(width: number, height: number): number {
  return Math.max(NARROWEST_RATIO, Math.min(WIDEST_RATIO, width / height));
}

function StageNote({ icon, title, lines }: { icon: IconName; title?: string; lines: readonly string[] }) {
  return (
    <View style={styles.note}>
      <Icon name={icon} color={colors.soft} />
      {title && (
        <Text style={styles.noteTitle} numberOfLines={2}>
          {title}
        </Text>
      )}
      {lines.map((line) => (
        <Text key={line} style={styles.noteLine}>
          {line}
        </Text>
      ))}
    </View>
  );
}

function UnreadyStage({ look, media, isTitled = false }: { look: MediaLook; media: MediaContent; isTitled?: boolean }) {
  const title = isTitled ? nameOf(media) : undefined;
  const icon = KIND_ICONS[media.mediaKind];
  switch (look.kind) {
    case "loading":
      return <ActivityIndicator color={colors.soft} accessibilityLabel="Loading" />;
    case "away":
      return <StageNote icon={icon} title={title} lines={[AWAY_TEXT]} />;
    case "failed":
      return <StageNote icon={icon} title={title} lines={[look.text, RETRY_HINT]} />;
    case "ready":
      return null;
  }
}

function ImageMedia({ media, place }: MediaProps) {
  const { look, retry, reject } = useChatMedia(place, media.path, media.isWritten);
  const uri = look.kind === "ready" ? look.uri : null;
  const [ratio, setRatio] = useState((uri !== null && ratiosSeen.get(uri)) || FIRST_RATIO);
  const [wasSeen] = useState(uri !== null);

  function fit(shown: string, width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    ratiosSeen.set(shown, frameRatio(width, height));
    setRatio(frameRatio(width, height));
  }

  return (
    <PressableScale
      style={[styles.image, { aspectRatio: ratio, maxWidth: TALLEST_IMAGE * ratio }]}
      color={colors.raised}
      pressedScale={PRESSED_SCALE}
      disabled={uri === null && look.kind !== "failed"}
      onPress={() => (uri === null ? retry() : openPhoto({ uri, label: media.caption }))}
      accessibilityLabel={spokenLook(media, look)}
      accessibilityState={{ busy: look.kind === "loading" }}
    >
      {uri === null ? (
        <UnreadyStage look={look} media={media} isTitled />
      ) : (
        <Image
          source={uri}
          style={styles.fill}
          contentFit="contain"
          transition={wasSeen ? null : motion.durations.fadeIn}
          onLoad={({ source }) => fit(uri, source.width, source.height)}
          onError={({ error }) => reject(error)}
        />
      )}
    </PressableScale>
  );
}

interface MediaCardProps {
  media: MediaContent;
  label: string;
  isBusy: boolean;
  isDisabled: boolean;
  onPress: () => void;
  children: ReactNode;
}

function MediaCard({ media, label, isBusy, isDisabled, onPress, children }: MediaCardProps) {
  return (
    <PressableScale
      style={styles.card}
      color={colors.raised}
      pressedColor={colors.raisedPressed}
      pressedScale={PRESSED_SCALE}
      disabled={isDisabled}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ busy: isBusy }}
    >
      <View style={styles.stage}>{children}</View>
      <View style={styles.footer}>
        <Text style={styles.caption} numberOfLines={2}>
          {nameOf(media)}
        </Text>
        <Text style={styles.kind}>{KIND_NAMES[media.mediaKind]}</Text>
      </View>
    </PressableScale>
  );
}

function VideoMedia({ media, place }: MediaProps) {
  const [isWanted, setIsWanted] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const isFocused = useIsFocused();
  const { look, retry } = useChatMedia(place, media.path, isWanted);
  const uri = look.kind === "ready" && look.isLatest ? look.uri : null;
  const isSettled = uri !== null || look.kind === "away" || look.kind === "failed";
  const isStopped = isWanted && (look.kind === "away" || look.kind === "failed");

  useEffect(() => {
    if (!isOpening || !isSettled) return;
    setIsOpening(false);
    if (uri !== null && isFocused) openVideo({ uri, label: media.caption });
  }, [isOpening, isSettled, uri, isFocused, media.caption]);

  function play() {
    if (look.kind === "failed") retry();
    setIsWanted(true);
    setIsOpening(true);
  }

  const shownLook: MediaLook = isOpening ? { kind: "loading" } : look;
  return (
    <MediaCard
      media={media}
      label={isOpening || isStopped ? spokenLook(media, shownLook) : spokenName(media)}
      isBusy={isOpening}
      isDisabled={!media.isWritten || isOpening}
      onPress={play}
    >
      {isStopped && !isOpening ? (
        <UnreadyStage look={look} media={media} />
      ) : (
        <View style={styles.play}>
          {isOpening ? (
            <ActivityIndicator color={colors.bright} accessibilityLabel="Loading" />
          ) : (
            <Icon name="play" size={PLAY_ICON_SIZE} strokeWidth={PLAY_STROKE} color={colors.bright} />
          )}
        </View>
      )}
    </MediaCard>
  );
}

function PagePreview({ uri, label, onUnreadable }: { uri: string; label: string; onUnreadable: () => void }) {
  const { html, hasFailed } = usePageHtml(uri);

  useEffect(() => {
    if (hasFailed) onUnreadable();
  }, [hasFailed, onUnreadable]);

  if (html === null) return null;
  return (
    <View
      style={styles.fill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <SandboxedPage html={html} label={label} />
    </View>
  );
}

function PageMedia({ id, media, place }: MediaProps) {
  const isLive = useIsLivePreview(id);
  const { look, retry, reject } = useChatMedia(place, media.path, media.isWritten);
  const uri = look.kind === "ready" ? look.uri : null;

  return (
    <MediaCard
      media={media}
      label={spokenLook(media, look)}
      isBusy={look.kind === "loading"}
      isDisabled={uri === null && look.kind !== "failed"}
      onPress={() => (uri === null ? retry() : openPage({ uri, label: media.caption }))}
    >
      {uri === null ? <UnreadyStage look={look} media={media} /> : <Icon name="file" color={colors.soft} />}
      {uri !== null && isLive && (
        <PagePreview key={uri} uri={uri} label={nameOf(media)} onUnreadable={() => reject("unreadable")} />
      )}
    </MediaCard>
  );
}

function MediaName({ media }: { media: MediaContent }) {
  return (
    <View style={styles.name} accessible accessibilityLabel={spokenName(media)}>
      <Icon name={KIND_ICONS[media.mediaKind]} color={colors.soft} />
      <Text style={styles.caption} numberOfLines={2}>
        {nameOf(media)}
      </Text>
    </View>
  );
}

export function MediaBlock({ id, media }: MediaBlockProps) {
  const place = useContext(ChatImageSource);
  if (!place) return <MediaName media={media} />;
  switch (media.mediaKind) {
    case "image":
      return <ImageMedia id={id} media={media} place={place} />;
    case "video":
      return <VideoMedia id={id} media={media} place={place} />;
    case "html":
      return <PageMedia id={id} media={media} place={place} />;
  }
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill },
  image: {
    width: "100%",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.card,
  },
  card: { overflow: "hidden", borderRadius: radii.card },
  stage: {
    aspectRatio: FIRST_RATIO,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sheet,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.statusRow,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  caption: { flex: 1, ...type.body, color: colors.bright, fontWeight: "500" },
  kind: { ...type.label, color: colors.soft },
  play: {
    width: PLAY_SIDE,
    height: PLAY_SIDE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.float,
  },
  note: { alignItems: "center", gap: space.xs, paddingHorizontal: space.xl },
  noteTitle: { ...type.body, color: colors.bright, fontWeight: "500", textAlign: "center", marginTop: space.xs },
  noteLine: { ...type.label, color: colors.soft, textAlign: "center" },
  name: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: sizes.listRow,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.card,
    backgroundColor: colors.raised,
  },
});
