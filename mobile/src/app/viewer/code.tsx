import { useState } from "react";
import { FlatList, ScrollView, StyleSheet, View } from "react-native";
import { CodeText } from "@/ui/chat/CodeText";
import { useFoot } from "@/ui/chat/dockMotion";
import { languageName } from "@/ui/chat/markdown/codePaint";
import { CopyButton } from "@/ui/chat/CopyButton";
import { NothingToShow, ViewerPage } from "@/ui/chat/ViewerPage";
import { shelvedCode, type ShelvedCode } from "@/ui/chat/viewerShelf";
import { colors, space } from "@/ui/theme";

const LINES_PER_CHUNK = 60;
const INSET = 18;

function chunksOf(source: string): string[] {
  const lines = source.split("\n");
  const chunks: string[] = [];
  for (let at = 0; at < lines.length; at += LINES_PER_CHUNK) {
    chunks.push(lines.slice(at, at + LINES_PER_CHUNK).join("\n"));
  }
  return chunks;
}

function WholeCode({ language, source }: ShelvedCode) {
  const foot = useFoot();
  return (
    <ViewerPage title={languageName(language)} trailing={<CopyButton text={source} label="Copy all" />}>
      <View style={styles.code}>
        <ScrollView horizontal contentContainerStyle={styles.wide}>
          <FlatList
            data={chunksOf(source)}
            keyExtractor={(_, index) => String(index)}
            renderItem={({ item }) => <CodeText source={item} language={language} />}
            contentContainerStyle={{ padding: INSET, paddingBottom: foot + space.xl }}
          />
        </ScrollView>
      </View>
    </ViewerPage>
  );
}

export default function CodeScreen() {
  const [code] = useState(shelvedCode);
  return code ? <WholeCode {...code} /> : <NothingToShow />;
}

const styles = StyleSheet.create({
  code: { flex: 1, backgroundColor: colors.well },
  wide: { minWidth: "100%" },
});
