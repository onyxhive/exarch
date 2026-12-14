import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { IconButton } from "./Button";

type ChatPage = "/[hiveId]/changes/[chatId]" | "/[hiveId]/files/[chatId]" | "/[hiveId]/git/[chatId]";

export function ChatShortcuts({ hiveId, chatId }: { hiveId: string; chatId: string }) {
  const open = (pathname: ChatPage) => router.push({ pathname, params: { hiveId, chatId } });
  return (
    <View style={styles.row}>
      <IconButton icon="diff" label="Changes" onPress={() => open("/[hiveId]/changes/[chatId]")} />
      <IconButton icon="folder" label="Files" onPress={() => open("/[hiveId]/files/[chatId]")} />
      <IconButton icon="branch" label="Git" onPress={() => open("/[hiveId]/git/[chatId]")} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
});
