import { View } from "react-native";
import { useMarkdown, type MarkedStyles } from "react-native-marked";
import { colors, fonts } from "./theme";

const theme = {
  colors: { text: colors.foreground, link: colors.primary, code: colors.codeBackground, border: colors.border },
};

const styles: MarkedStyles = {
  text: { color: colors.foreground, fontSize: 15, lineHeight: 22 },
  codespan: { fontFamily: fonts.mono, fontSize: 13, backgroundColor: colors.codeBackground },
  code: { backgroundColor: colors.codeBackground, borderRadius: 8, padding: 10 },
  codeText: { fontFamily: fonts.mono, fontSize: 12, color: colors.foreground },
};

export function AgentMarkdown({ markdown }: { markdown: string }) {
  const elements = useMarkdown(markdown, { colorScheme: "dark", theme, styles });
  return <View>{elements}</View>;
}
