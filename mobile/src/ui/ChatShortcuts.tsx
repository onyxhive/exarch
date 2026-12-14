import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { IconButton } from "./Button";
import { HeaderMenu } from "./HeaderMenu";

type ChatPage = "/[hiveId]/changes/[chatId]" | "/[hiveId]/files/[chatId]" | "/[hiveId]/git/[chatId]";

export function ChatShortcuts({ hiveId, chatId }: { hiveId: string; chatId: string }) {
  const open = (pathname: ChatPage) => router.push({ pathname, params: { hiveId, chatId } });
  const openTerminal = () => router.push({ pathname: "/[hiveId]/terminal/session", params: { hiveId, chatId } });
  return (
    <View style={styles.row}>
      <IconButton icon="diff" label="Changes" onPress={() => open("/[hiveId]/changes/[chatId]")} />
      <HeaderMenu
        title="This session"
        actions={[
          { icon: "folder", label: "Files", onPress: () => open("/[hiveId]/files/[chatId]") },
          { icon: "branch", label: "Git", onPress: () => open("/[hiveId]/git/[chatId]") },
          { icon: "terminal", label: "Terminal", onPress: openTerminal },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
});
