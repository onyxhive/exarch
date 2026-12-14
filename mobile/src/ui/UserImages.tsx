import { createContext, memo, useContext, useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { ImageAttachment } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { isImageAttachment, isReferencedImage, type ReferencedImage } from "@/hive/chatImages";
import { useChatImage } from "@/hive/chatImageStore";
import { colors, radii, space } from "./theme";

const THUMBNAIL_SIDE = 72;

export interface ChatImageSource {
  client: HiveClient;
  chatId: string;
}

export const ChatImageSourceContext = createContext<ChatImageSource | null>(null);

function Thumbnail({ image }: { image: ImageAttachment }) {
  const source = useMemo(() => ({ uri: imageSourceOf(image) }), [image]);
  return <Image source={source} style={styles.thumbnail} accessibilityLabel="Attached image" />;
}

function Placeholder() {
  return <View style={[styles.thumbnail, styles.placeholder]} accessibilityLabel="Attached image, loading" />;
}

function FetchedThumbnail({ image, source }: { image: ReferencedImage; source: ChatImageSource }) {
  const loaded = useChatImage(source.client, source.chatId, image.imageRef);
  return loaded ? <Thumbnail image={loaded} /> : <Placeholder />;
}

function ReferencedThumbnail({ image }: { image: ReferencedImage }) {
  const source = useContext(ChatImageSourceContext);
  return source ? <FetchedThumbnail image={image} source={source} /> : <Placeholder />;
}

function thumbnailKey(image: unknown, index: number): string {
  return isReferencedImage(image) ? `${image.imageRef.lineId}:${image.imageRef.index}` : String(index);
}

export const UserImages = memo(function UserImages({ images }: { images: readonly unknown[] }) {
  if (images.length === 0) return null;
  return (
    <View style={styles.row}>
      {images.map((image, index) => {
        const key = thumbnailKey(image, index);
        if (isReferencedImage(image)) return <ReferencedThumbnail key={key} image={image} />;
        return isImageAttachment(image) ? <Thumbnail key={key} image={image} /> : null;
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    alignSelf: "flex-end",
    maxWidth: "88%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: space.xs,
  },
  thumbnail: { width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE, borderRadius: radii.control },
  placeholder: { backgroundColor: colors.message, borderWidth: 1, borderColor: colors.border },
});
