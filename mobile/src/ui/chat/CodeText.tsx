import { StyleSheet, Text } from "react-native";
import { colors, space, type } from "../theme";
import { CODE_TONES, exactMono, tones } from "./chatTheme";
import { diffLineTone, isDiff, paintCode } from "./markdown/codePaint";

interface CodeTextProps {
  source: string;
  language: string;
}

export function CodeText({ source, language }: CodeTextProps) {
  if (isDiff(language)) {
    return source.split("\n").map((line, index) => (
      <Text key={index} style={[styles.code, styles.diffLine, styles[diffLineTone(line)]]}>
        {line || " "}
      </Text>
    ));
  }
  return (
    <Text style={styles.code} selectable>
      {paintCode(source, language).map(({ text, tone }, index) =>
        tone === "plain" ? text : <Text key={index} style={CODE_TONES[tone]}>{text}</Text>,
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  code: { ...type.code, ...exactMono, color: tones.code },
  diffLine: { paddingHorizontal: space.page },
  added: { color: tones.addedLine, backgroundColor: colors.additionBackground },
  removed: { color: tones.removedLine, backgroundColor: colors.deletionBackground },
  same: {},
});
