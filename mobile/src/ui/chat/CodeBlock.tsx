import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "../PressableScale";
import { colors, radii, TOUCH_TARGET, type } from "../theme";
import { tones } from "./chatTheme";
import { CodeText } from "./CodeText";
import { CopyButton } from "./CopyButton";
import { FadedScroller } from "./FadedScroller";
import { isDiff, languageName } from "./markdown/codePaint";
import { openCode } from "./viewerShelf";

interface CodeBlockProps {
  language: string;
  source: string;
  lineCount: number;
}

const SHOWN_LINES = 14;
const SPARED_LINES = 3;
const INSET = 17;
const PRESSED_SCALE = 1;

function firstLines(source: string, count: number): string {
  let end = -1;
  for (let line = 0; line < count; line += 1) {
    const next = source.indexOf("\n", end + 1);
    if (next === -1) return source;
    end = next;
  }
  return source.slice(0, end);
}

export function CodeBlock({ language, source, lineCount }: CodeBlockProps) {
  const name = languageName(language);
  const isClipped = lineCount > SHOWN_LINES + SPARED_LINES;
  const shown = isClipped ? firstLines(source, SHOWN_LINES) : source;

  return (
    <View style={styles.block}>
      <View style={styles.header}>
        <Text style={styles.language}>{name}</Text>
        <CopyButton text={source} label="Copy code" />
      </View>
      <FadedScroller
        background={colors.well}
        label={`${name} code`}
        contentStyle={[styles.code, isClipped && styles.clipped, isDiff(language) && styles.diff]}
      >
        <View>
          <CodeText source={shown} language={language} />
        </View>
      </FadedScroller>
      {isClipped && (
        <PressableScale
          style={styles.more}
          color={tones.codeFooter}
          pressedColor={colors.raised}
          pressedScale={PRESSED_SCALE}
          onPress={() => openCode({ language, source })}
        >
          <Text style={styles.moreLabel}>{`Show all ${lineCount} lines`}</Text>
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { overflow: "hidden", borderRadius: radii.card, backgroundColor: colors.well },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
    paddingRight: 4,
    paddingLeft: INSET,
  },
  language: { ...type.label, lineHeight: 20, color: colors.soft },
  code: { paddingHorizontal: INSET, paddingBottom: INSET },
  clipped: { paddingBottom: 0 },
  diff: { paddingHorizontal: 0 },
  more: { minHeight: TOUCH_TARGET, alignItems: "center", justifyContent: "center" },
  moreLabel: { ...type.body, color: colors.bright, fontWeight: "600" },
});
