import { useMemo } from "react";
import { View } from "react-native";
import { Renderer, useMarkdown, type MarkedStyles } from "react-native-marked";
import { streamingMarkdown } from "@/hive/streamingMarkdown";
import { colors, fonts, radii, space, type } from "./theme";
import { useThrottledValue } from "./useThrottledValue";

const STREAMING_RENDER_MS = 150;

const theme = {
  colors: { text: colors.foreground, link: colors.link, code: colors.codeBackground, border: colors.border },
};

const heading = { color: colors.foreground, fontWeight: "600" as const, marginTop: space.md, marginBottom: space.xs };

const styles: MarkedStyles = {
  text: { ...type.reading, color: colors.foreground },
  paragraph: { paddingVertical: space.xs },
  strong: { ...type.reading, fontWeight: "700" },
  em: { ...type.reading },
  link: { ...type.reading, fontStyle: "normal", fontWeight: "500", textDecorationLine: "underline", color: colors.link },
  li: { ...type.reading },
  h1: { ...heading, ...type.headline, borderBottomWidth: 0, paddingBottom: 0 },
  h2: { ...heading, ...type.subhead, borderBottomWidth: 0, paddingBottom: 0 },
  h3: { ...heading, ...type.reading },
  h4: { ...heading, ...type.body },
  h5: { ...heading, ...type.body },
  h6: { ...heading, ...type.body },
  blockquote: { borderLeftWidth: 2, paddingLeft: space.md, opacity: 1 },
  hr: { marginVertical: space.lg },
  codespan: {
    fontFamily: fonts.mono,
    fontSize: type.code.fontSize,
    fontStyle: "normal",
    fontWeight: "400",
    backgroundColor: colors.inlineCode,
  },
  code: {
    marginVertical: space.xs,
    padding: space.md,
    borderRadius: radii.control,
    backgroundColor: colors.codeBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  codeText: { ...type.code, color: colors.foreground },
};

export function AgentMarkdown({ markdown }: { markdown: string }) {
  const renderer = useMemo(() => new Renderer(), [markdown]);
  const elements = useMarkdown(markdown, { colorScheme: "dark", theme, styles, renderer });
  return <View>{elements}</View>;
}

export function AgentMessage({ markdown, isStreaming }: { markdown: string; isStreaming: boolean }) {
  const throttled = useThrottledValue(markdown, STREAMING_RENDER_MS);
  return <AgentMarkdown markdown={isStreaming ? streamingMarkdown(throttled) : markdown} />;
}
