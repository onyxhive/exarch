import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { PhotoAttachments } from "@/hive/photoAttachments";
import { Icon } from "./Icon";
import { colors, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET } from "./theme";

const THUMBNAIL_SIDE = 64;
const REMOVE_SIDE = 22;
const REMOVE_HIT_SLOP = (TOUCH_TARGET - REMOVE_SIDE) / 2;

interface AttachPhotoButtonProps {
  attachments: PhotoAttachments;
  isEnabled: boolean;
}

export function AttachPhotoButton({ attachments, isEnabled }: AttachPhotoButtonProps) {
  const canPress = isEnabled && attachments.canAddMore;

  function chooseSource() {
    Alert.alert("Attach a photo", undefined, [
      { text: "Take photo", onPress: () => void attachments.addFromCamera() },
      { text: "Choose from library", onPress: () => void attachments.addFromLibrary() },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  return (
    <Pressable
      style={({ pressed }) => [styles.attach, pressed && styles.attachPressed, !canPress && styles.disabled]}
      onPress={chooseSource}
      disabled={!canPress}
      accessibilityRole="button"
      accessibilityLabel="Attach a photo"
      accessibilityState={{ disabled: !canPress, busy: attachments.isPreparing }}
    >
      {attachments.isPreparing ? (
        <ActivityIndicator size="small" color={colors.secondaryLabel} />
      ) : (
        <Icon name="image" />
      )}
    </Pressable>
  );
}

export function PendingPhotos({ attachments }: { attachments: PhotoAttachments }) {
  if (attachments.photos.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.row}
    >
      {attachments.photos.map((photo, index) => (
        <View key={String(index)} style={styles.thumbnailFrame}>
          <Image
            source={{ uri: imageSourceOf(photo) }}
            style={styles.thumbnail}
            accessibilityLabel={`Photo ${index + 1}`}
          />
          <Pressable
            style={styles.remove}
            onPress={() => attachments.remove(index)}
            hitSlop={REMOVE_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`Remove photo ${index + 1}`}
          >
            <Icon name="close" size={SMALL_ICON_SIZE} color={colors.foreground} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  attach: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.message,
  },
  attachPressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },
  row: { gap: space.sm, paddingHorizontal: space.md, paddingTop: space.xs },
  thumbnailFrame: { width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE },
  thumbnail: {
    width: THUMBNAIL_SIDE,
    height: THUMBNAIL_SIDE,
    borderRadius: radii.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  remove: {
    position: "absolute",
    top: space.xs,
    right: space.xs,
    width: REMOVE_SIDE,
    height: REMOVE_SIDE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.scrim,
  },
});
