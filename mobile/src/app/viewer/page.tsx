import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, StyleSheet, Text, View } from "react-native";
import { useFoot } from "@/ui/chat/dockMotion";
import { SandboxedPage } from "@/ui/chat/SandboxedPage";
import { usePageHtml } from "@/ui/chat/usePageHtml";
import { NothingToShow, ViewerPage } from "@/ui/chat/ViewerPage";
import { shelvedPage, type ShelvedFile } from "@/ui/chat/viewerShelf";
import { colors, type } from "@/ui/theme";

const UNREADABLE = "Couldn't load this file. Open it again from the chat.";

function WholePage({ uri, label }: ShelvedFile) {
  const foot = useFoot();
  const title = label || "Page";
  const { html, hasFailed } = usePageHtml(uri);
  return (
    <ViewerPage title={title}>
      <KeyboardAvoidingView style={styles.frame} behavior="padding">
        <View style={[styles.frame, { paddingBottom: foot }]}>
          {html !== null && <SandboxedPage html={html} label={title} />}
          {html === null && (
            <View style={styles.unready}>
              {hasFailed ? (
                <Text style={styles.problem}>{UNREADABLE}</Text>
              ) : (
                <ActivityIndicator color={colors.soft} accessibilityLabel="Opening the page" />
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </ViewerPage>
  );
}

export default function PageScreen() {
  const [page] = useState(shelvedPage);
  return page ? <WholePage {...page} /> : <NothingToShow />;
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  unready: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 48 },
  problem: { ...type.rowTitle, color: colors.soft, textAlign: "center" },
});
