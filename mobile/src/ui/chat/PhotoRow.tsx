import { useRef, type ComponentRef } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { PhotoAttachments } from "@/hive/photoAttachments";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, radii } from "../theme";

const PHOTO_SIDE = 64;
const BADGE_SIDE = 22;
const TARGET_SIDE = 44;
const BADGE_OVERHANG = 5;
const BADGE_ICON_SIZE = 14;
const BADGE_STROKE = 2.6;

export function PhotoRow({ attachments }: { attachments: PhotoAttachments }) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  if (attachments.photos.length === 0) return null;
  return (
    <ScrollView
      ref={scroller}
      horizontal
      style={styles.row}
      contentContainerStyle={styles.photos}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}
    >
      {attachments.photos.map((photo, index) => (
        <View key={`${index}:${photo.dataBase64.length}`} style={styles.frame}>
          <Image
            source={imageSourceOf(photo)}
            style={styles.photo}
            contentFit="cover"
            accessibilityLabel={`Photo ${index + 1}`}
          />
          <PressableScale
            style={styles.remove}
            onPress={() => attachments.remove(index)}
            accessibilityLabel={`Remove photo ${index + 1}`}
          >
            <View style={styles.badge}>
              <Icon name="close" size={BADGE_ICON_SIZE} strokeWidth={BADGE_STROKE} color={colors.ink} />
            </View>
          </PressableScale>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0, marginHorizontal: -8 },
  photos: { gap: 14, paddingTop: 14, paddingHorizontal: 22, paddingBottom: 2 },
  frame: { width: PHOTO_SIDE, height: PHOTO_SIDE },
  photo: { width: PHOTO_SIDE, height: PHOTO_SIDE, borderRadius: radii.control, backgroundColor: colors.well },
  remove: {
    position: "absolute",
    top: -(TARGET_SIDE - BADGE_SIDE) / 2 - BADGE_OVERHANG,
    right: -(TARGET_SIDE - BADGE_SIDE) / 2 - BADGE_OVERHANG,
    width: TARGET_SIDE,
    height: TARGET_SIDE,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    width: BADGE_SIDE,
    height: BADGE_SIDE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.bright,
  },
});
