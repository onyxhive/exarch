import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import {
  byteSizeLabel,
  chatTarget,
  isSecretRefusal,
  nameOf,
  numberedLines,
  type FileContent,
} from "@/hive/projectFiles";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { colors, fonts, space, type } from "@/ui/theme";

const LINE_NUMBER_WIDTH = 44;

function SecretNotice({ onReveal }: { onReveal: () => void }) {
  return (
    <View style={styles.notice}>
      <Icon name="lock" color={colors.warning} />
      <Text style={styles.noticeTitle}>This file may hold secrets</Text>
      <Text style={styles.noticeText}>It stays closed unless you open it on purpose.</Text>
      <Button label="Show anyway" tone="danger" onPress={onReveal} />
    </View>
  );
}

function FileText({ content, bottomInset }: { content: FileContent; bottomInset: number }) {
  const lines = useMemo(() => numberedLines(content.text ?? ""), [content.text]);
  const truncation = content.isTruncated ? (
    <Text style={styles.note}>{`Showing the first part of this ${byteSizeLabel(content.size)} file.`}</Text>
  ) : undefined;
  return (
    <FlashList
      data={lines}
      keyExtractor={(line) => String(line.number)}
      contentContainerStyle={[styles.code, { paddingBottom: bottomInset + space.lg }]}
      renderItem={({ item }) => (
        <View style={styles.line}>
          <Text style={styles.lineNumber}>{item.number}</Text>
          <Text style={styles.lineText} selectable>
            {item.text}
          </Text>
        </View>
      )}
      ListFooterComponent={truncation}
    />
  );
}

function FileBody({ content, bottomInset }: { content: FileContent; bottomInset: number }) {
  if (content.isBinary) {
    return <Text style={styles.empty}>{`Binary file, ${byteSizeLabel(content.size)}. Not shown.`}</Text>;
  }
  if (content.text === "") return <Text style={styles.empty}>This file is empty.</Text>;
  return <FileText content={content} bottomInset={bottomInset} />;
}

function FileViewer({ client }: HiveConnection) {
  const { chatId, path } = useLocalSearchParams<{ chatId: string; path: string }>();
  const status = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const [isRevealed, setIsRevealed] = useState(false);
  const args = { target: chatTarget(chatId), relPath: path, revealSecrets: isRevealed };
  const file = useHiveQuery<FileContent>(client, "read_file", args);
  const isSecretRefused = isSecretRefusal(file.error);
  const isLoading = file.data === null && file.error === null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: nameOf(path) }} />
      <Banner status={status} error={isSecretRefused ? null : file.error} />
      {isLoading && (
        <ActivityIndicator
          style={styles.loading}
          color={colors.mutedForeground}
          accessibilityLabel="Loading file"
        />
      )}
      {isSecretRefused && !isRevealed && <SecretNotice onReveal={() => setIsRevealed(true)} />}
      {file.data && <FileBody content={file.data} bottomInset={insets.bottom} />}
    </View>
  );
}

export default function FileScreen() {
  return <HiveGate render={(connection) => <FileViewer {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { marginTop: space.xl },
  code: { paddingVertical: space.sm },
  line: { flexDirection: "row", paddingRight: space.md },
  lineNumber: {
    width: LINE_NUMBER_WIDTH,
    paddingRight: space.sm,
    ...type.caption,
    fontFamily: fonts.mono,
    color: colors.secondaryLabel,
    textAlign: "right",
  },
  lineText: { flex: 1, ...type.caption, fontFamily: fonts.mono, color: colors.foreground },
  note: { padding: space.lg, ...type.label, color: colors.secondaryLabel, textAlign: "center" },
  empty: { padding: space.xl, ...type.body, color: colors.mutedForeground, textAlign: "center" },
  notice: { alignItems: "center", gap: space.sm, padding: space.xl },
  noticeTitle: { ...type.title, color: colors.foreground, fontWeight: "600" },
  noticeText: { ...type.body, color: colors.mutedForeground, textAlign: "center" },
});
