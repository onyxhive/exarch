import { useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { CopyButton } from "@/ui/chat/CopyButton";
import { useFoot } from "@/ui/chat/dockMotion";
import { messagePieces } from "@/ui/chat/messageCut";
import { userParts } from "@/ui/chat/userParts";
import { UserPartView } from "@/ui/chat/UserPartView";
import { NothingToShow, ViewerPage } from "@/ui/chat/ViewerPage";
import { shelvedMessage } from "@/ui/chat/viewerShelf";
import { space } from "@/ui/theme";

function WholeMessage({ text }: { text: string }) {
  const foot = useFoot();
  const [pieces] = useState(() => messagePieces(userParts(text)));
  return (
    <ViewerPage title="Your message" trailing={<CopyButton text={text} label="Copy message" />}>
      <FlatList
        data={pieces}
        keyExtractor={(_, index) => String(index)}
        renderItem={({ item }) => (
          <View style={item.kind === "code" && styles.code}>
            <UserPartView part={item} />
          </View>
        )}
        contentContainerStyle={[styles.message, { paddingBottom: foot + space.xl }]}
      />
    </ViewerPage>
  );
}

export default function MessageScreen() {
  const [message] = useState(shelvedMessage);
  return message === null ? <NothingToShow /> : <WholeMessage text={message} />;
}

const styles = StyleSheet.create({
  message: { paddingTop: space.sm, paddingHorizontal: space.page },
  code: { marginVertical: space.md, marginHorizontal: -space.sm },
});
