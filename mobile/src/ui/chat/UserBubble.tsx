import { createContext, useContext } from "react";
import { Keyboard, StyleSheet, Text, View, type AccessibilityActionEvent } from "react-native";
import { setStringAsync } from "expo-clipboard";
import { Image } from "expo-image";
import { ScrollView } from "react-native-gesture-handler";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { ImageAttachment } from "@desktop/types";
import { isImageAttachment, isReferencedImage, type ReferencedImage } from "@/hive/chatImages";
import type { HiveClient } from "@/hive/client";
import { useChatImage } from "@/hive/imageStore";
import { fullTime, spokenSentTime } from "@/hive/messageTime";
import type { MenuAction } from "../ActionSheet";
import { lightHaptic } from "../haptics";
import { HoldContext } from "../HoldContext";
import { Icon } from "../Icon";
import { useMenu } from "../Menu";
import { PressableScale } from "../PressableScale";
import { colors, radii, shadows, sizes, space, TOUCH_TARGET, type } from "../theme";
import { useToday } from "../useToday";
import { tones } from "./chatTheme";
import { shownMessage } from "./messageCut";
import { messageActions, type MessageAction } from "./messageMenu";
import { WithoutSelection } from "./SelectableText";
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
  happenedAt: number | null;
  sendState: SendState;
  onRetry: () => void;
  onDiscard: () => void;
  onResend: () => void;
}

const PHOTO_SIDE = 88;
const UNDO_ICON_SIZE = 18;
const SENDING_OPACITY = 0.6;
const PHOTO_LABEL = "Photo";
const BUBBLE_PRESSED_SCALE = 1;

export const ChatImageSource = createContext<ImageSource | null>(null);
export const CanResendContext = createContext(false);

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

async function copyMessage(text: string): Promise<void> {
  await setStringAsync(text);
  lightHaptic();
}

function useMessageMenu({ text, happenedAt, sendState, onResend }: UserBubbleProps) {
  const canResend = useContext(CanResendContext);
  const today = useToday();
  const menuActions: Readonly<Record<MessageAction, MenuAction>> = {
    copy: { label: "Copy", icon: "copy", onPress: () => void copyMessage(text) },
    resend: { label: "Resend", icon: "arrowUp", onPress: onResend },
  };
  const offered = messageActions({ text, sendState, canResend });
  const header = happenedAt === null ? null : fullTime(happenedAt, today);
  const { anchor, openFromLongPress } = useMenu(offered.map((action) => menuActions[action]), header);

  function runAction({ nativeEvent }: AccessibilityActionEvent) {
    const action = offered.find((name) => name === nativeEvent.actionName);
    if (action) menuActions[action].onPress();
  }

  return {
    anchor,
    hold: offered.length > 0 || header !== null ? openFromLongPress : undefined,
    spoken: {
      accessibilityHint: happenedAt === null ? undefined : spokenSentTime(happenedAt, today),
      accessibilityActions: offered.map((name) => ({ name, label: menuActions[name].label })),
      onAccessibilityAction: runAction,
    },
  };
}

function BubbleContent({ text, images }: Pick<UserBubbleProps, "text" | "images">) {
  const { parts, isCut } = shownMessage(userParts(text));
  return (
    <>
      {images.length > 0 && (
        <ScrollView
          horizontal
          style={styles.photoScroller}
          contentContainerStyle={styles.photos}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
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
    </>
  );
}

export function UserBubble(props: UserBubbleProps) {
  const { text, images, sendState, onRetry, onDiscard } = props;
  const { anchor, hold, spoken } = useMessageMenu(props);
  return (
    <View style={styles.turn}>
      <PressableScale
        ref={anchor}
        style={[styles.bubble, sendState === "sending" && styles.sending]}
        color={colors.raised}
        pressedColor={colors.raisedPressed}
        pressedScale={BUBBLE_PRESSED_SCALE}
        android_disableSound
        onPress={() => Keyboard.dismiss()}
        onLongPress={hold}
        accessibilityRole="text"
        {...spoken}
      >
        <HoldContext value={hold}>
          <WithoutSelection>
            <BubbleContent text={text} images={images} />
          </WithoutSelection>
        </HoldContext>
      </PressableScale>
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
