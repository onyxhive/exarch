import { StyleSheet, View } from "react-native";
import { sizes } from "../theme";
import { CopyButton } from "./CopyButton";

const LINE_HEIGHT = 24;
const ICON_INSET = 12;

export function CopyReply({ text }: { text: string }) {
  return (
    <View style={styles.line}>
      <CopyButton text={text} label="Copy reply" style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { height: LINE_HEIGHT, alignItems: "flex-start" },
  button: {
    flexDirection: "row-reverse",
    marginVertical: (LINE_HEIGHT - sizes.statusRow) / 2,
    marginLeft: -ICON_INSET,
  },
});
