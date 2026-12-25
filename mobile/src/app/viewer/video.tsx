import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { tones } from "@/ui/chat/chatTheme";
import { useFoot } from "@/ui/chat/dockMotion";
import { NothingToShow, ViewerPage } from "@/ui/chat/ViewerPage";
import { shelvedVideo, type ShelvedFile } from "@/ui/chat/viewerShelf";
import { isOwnPage, videoPageOf } from "@/ui/chat/webPages";
import { colors } from "@/ui/theme";

const ANY_ORIGIN = ["*"];
const PAGE_COLORS = { background: tones.viewer, text: colors.soft };

function WholeVideo({ uri, label }: ShelvedFile) {
  const foot = useFoot();
  const title = label || "Video";
  const [page] = useState(() => videoPageOf(uri, PAGE_COLORS));
  return (
    <ViewerPage title={title} background={tones.viewer}>
      <View style={[styles.frame, { paddingBottom: foot }]}>
        <WebView
          source={page}
          originWhitelist={ANY_ORIGIN}
          onShouldStartLoadWithRequest={({ url }) => url === page.baseUrl || isOwnPage(url)}
          allowFileAccess
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          setSupportMultipleWindows={false}
          setBuiltInZoomControls={false}
          domStorageEnabled={false}
          thirdPartyCookiesEnabled={false}
          scrollEnabled={false}
          overScrollMode="never"
          textZoom={100}
          style={styles.video}
          accessibilityLabel={title}
        />
      </View>
    </ViewerPage>
  );
}

export default function VideoScreen() {
  const [video] = useState(shelvedVideo);
  return video ? <WholeVideo {...video} /> : <NothingToShow />;
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  video: { backgroundColor: tones.viewer },
});
