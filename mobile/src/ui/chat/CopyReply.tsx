import { StyleSheet, View } from "react-native";
import { shortTime, spokenSentTime } from "@/hive/messageTime";
import { sizes } from "../theme";
import { useToday } from "../useToday";
import { CopyButton } from "./CopyButton";

const LINE_HEIGHT = 24;
const ICON_INSET = 12;

const COPY_LABEL = "Copy reply";

interface CopyReplyProps {
  text: string;
  happenedAt: number | null;
}

export function CopyReply({ text, happenedAt }: CopyReplyProps) {
  const today = useToday();
  const isDated = happenedAt !== null;
  return (
    <View style={styles.line}>
      <CopyButton
        text={text}
        label={isDated ? `${COPY_LABEL}, ${spokenSentTime(happenedAt, today)}` : COPY_LABEL}
        restingNote={isDated ? shortTime(happenedAt, today) : undefined}
        style={styles.button}
      />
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
