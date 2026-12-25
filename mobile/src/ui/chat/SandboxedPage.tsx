import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors, space, type } from "../theme";
import { isOutsidePage, isOwnPage } from "./webPages";

const LONGEST_COVER_MS = 1500;
const ANY_ORIGIN = ["*"];

export function SandboxedPage({ html, label }: { html: string; label: string }) {
  const [isCovered, setIsCovered] = useState(true);
  const [hasStrayed, setHasStrayed] = useState(false);

  useEffect(() => {
    const uncovering = setTimeout(() => setIsCovered(false), LONGEST_COVER_MS);
    return () => clearTimeout(uncovering);
  }, []);

  if (hasStrayed) {
    return (
      <View style={styles.strayed}>
        <Text style={styles.strayedText}>This page tried to open another site, so it was stopped.</Text>
      </View>
    );
  }
  return (
    <View style={styles.page}>
      <WebView
        source={{ html }}
        originWhitelist={ANY_ORIGIN}
        onShouldStartLoadWithRequest={({ url }) => isOwnPage(url)}
        onLoadStart={({ nativeEvent }) => isOutsidePage(nativeEvent.url) && setHasStrayed(true)}
        onLoadEnd={() => setIsCovered(false)}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
        geolocationEnabled={false}
        allowsLinkPreview={false}
        overScrollMode="never"
        textZoom={100}
        accessibilityLabel={label}
      />
      {isCovered && <View style={styles.cover} />}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  cover: { ...StyleSheet.absoluteFill, backgroundColor: colors.raised },
  strayed: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl },
  strayedText: { ...type.body, color: colors.soft, textAlign: "center" },
});
