import { createContext, useContext } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { ScrollView } from "react-native-gesture-handler";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { ImageAttachment } from "@desktop/types";
import { isImageAttachment, isReferencedImage, type ReferencedImage } from "@/hive/chatImages";
import type { HiveClient } from "@/hive/client";
import { useChatImage } from "@/hive/imageStore";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, radii, shadows, sizes, space, TOUCH_TARGET, type } from "../theme";
import { tones } from "./chatTheme";
import { shownMessage } from "./messageCut";
import type { SendState } from "./threadRows";
import { userParts } from "./userParts";
import { UserPartView } from "./UserPartView";
import { openMessage, openPhoto } from "./viewerShelf";

interface ImageSource {
  readonly client: HiveClient;
  readonly chatId: string;
}

interface UserBubbleProps {
  text: string;
  images: readonly unknown[];
  sendState: SendState;
  onRetry: () => void;
  onDiscard: () => void;
}

const PHOTO_SIDE = 88;
const UNDO_ICON_SIZE = 18;
const SENDING_OPACITY = 0.6;
const PHOTO_LABEL = "Photo";

export const ChatImageSource = createContext<ImageSource | null>(null);

function Photo({ image }: { image: ImageAttachment }) {
  const uri = imageSourceOf(image);
  return (
    <PressableScale onPress={() => openPhoto({ uri, label: PHOTO_LABEL })} accessibilityLabel="Open photo">
      <Image source={uri} style={styles.photo} contentFit="cover" />
    </PressableScale>
  );
}

function FetchedPhoto({ image, source }: { image: ReferencedImage; source: ImageSource }) {
  const loaded = useChatImage(source.client, source.chatId, image.imageRef);
  return loaded ? <Photo image={loaded} /> : <View style={styles.photo} accessibilityLabel="Photo, loading" />;
}

function AnyPhoto({ image }: { image: unknown }) {
  const source = useContext(ChatImageSource);
  if (isReferencedImage(image)) return source && <FetchedPhoto image={image} source={source} />;
  return isImageAttachment(image) ? <Photo image={image} /> : null;
}

function photoKey(image: unknown, index: number): string {
  return isReferencedImage(image) ? `${image.imageRef.lineId}:${image.imageRef.index}` : String(index);
}

function NotSent({ onRetry, onDiscard }: Pick<UserBubbleProps, "onRetry" | "onDiscard">) {
  return (
    <View style={styles.notSent} accessibilityLiveRegion="polite">
      <Text style={styles.notSentText}>Not sent</Text>
      <PressableScale style={styles.textButton} onPress={onDiscard} accessibilityLabel="Delete this message">
        <Text style={styles.textButtonLabel}>Delete</Text>
      </PressableScale>
      <PressableScale
        style={styles.retry}
        color={colors.raised}
        pressedColor={colors.raisedPressed}
        onPress={onRetry}
        accessibilityLabel="Send again"
      >
        <Icon name="undo" size={UNDO_ICON_SIZE} color={colors.bright} />
        <Text style={styles.retryLabel}>Send again</Text>
      </PressableScale>
    </View>
  );
}

export function UserBubble({ text, images, sendState, onRetry, onDiscard }: UserBubbleProps) {
  const { parts, isCut } = shownMessage(userParts(text));
  return (
    <View style={styles.turn}>
      <View style={[styles.bubble, sendState === "sending" && styles.sending]}>
        {images.length > 0 && (
          <ScrollView
            horizontal
            style={styles.photoScroller}
            contentContainerStyle={styles.photos}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {images.map((image, index) => (
              <AnyPhoto key={photoKey(image, index)} image={image} />
            ))}
          </ScrollView>
        )}
        {parts.map((part, index) => (
          <View key={index} style={part.kind === "code" && styles.code}>
            <UserPartView part={part} />
          </View>
        ))}
        {isCut && (
          <PressableScale
            style={styles.showAll}
            onPress={() => openMessage(text)}
            accessibilityLabel="Show all of this message"
          >
            <Text style={styles.textButtonLabel}>Show all</Text>
          </PressableScale>
        )}
      </View>
      {sendState === "failed" && <NotSent onRetry={onRetry} onDiscard={onDiscard} />}
    </View>
  );
}

const styles = StyleSheet.create({
  turn: { alignItems: "flex-end", gap: space.xs },
  bubble: {
    maxWidth: "88%",
    paddingTop: 12,
    paddingHorizontal: 17,
    paddingBottom: 13,
    borderRadius: radii.bubble,
    borderBottomRightRadius: 8,
    backgroundColor: colors.raised,
    boxShadow: shadows.raised,
  },
  sending: { opacity: SENDING_OPACITY },
  photoScroller: { flexGrow: 0, marginTop: 2, marginHorizontal: -5, marginBottom: space.gutter },
  photos: { gap: space.sm },
  photo: { width: PHOTO_SIDE, height: PHOTO_SIDE, borderRadius: radii.control, backgroundColor: colors.well },
  code: { marginTop: space.gutter, marginHorizontal: -7, marginBottom: 2 },
  showAll: {
    alignSelf: "flex-start",
    minHeight: TOUCH_TARGET,
    justifyContent: "center",
    marginLeft: -space.md,
    marginBottom: -space.sm,
    paddingHorizontal: space.md,
    borderRadius: radii.control,
  },
  notSent: { flexDirection: "row", alignItems: "center", gap: space.xs },
  notSentText: { ...type.label, color: tones.problemText, paddingRight: space.xs },
  textButton: {
    height: sizes.statusRow,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
  },
  textButtonLabel: { ...type.label, color: colors.soft, fontWeight: "500" },
  retry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: sizes.statusRow,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
  },
  retryLabel: { ...type.label, color: colors.bright, fontWeight: "600" },
});
