import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { tones } from "@/ui/chat/chatTheme";
import { useFoot } from "@/ui/chat/dockMotion";
import { NothingToShow, ViewerPage } from "@/ui/chat/ViewerPage";
import { shelvedPhoto } from "@/ui/chat/viewerShelf";
import { ZoomablePhoto } from "@/ui/chat/ZoomablePhoto";

export default function PhotoScreen() {
  const [photo] = useState(shelvedPhoto);
  const foot = useFoot();
  if (!photo) return <NothingToShow />;
  return (
    <ViewerPage title={photo.label || "Image"} background={tones.viewer}>
      <View style={[styles.frame, { paddingBottom: foot }]}>
        <ZoomablePhoto uri={photo.uri} label={photo.label || "Image"} />
      </View>
    </ViewerPage>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, overflow: "hidden" },
});
