import { Linking, StyleSheet, Text, type TextStyle } from "react-native";
import { colors } from "../theme";
import { exactMono, INLINE_CODE_RATIO, tones } from "./chatTheme";
import { plainText, safeUrl, type Inline } from "./markdown/inline";
import { openPhoto } from "./viewerShelf";

interface InlineTextProps {
  nodes: readonly Inline[];
  fontSize: number;
  codeBackground?: string;
}

export function openLink(url: string): void {
  const safe = safeUrl(url);
  if (safe) Linking.openURL(safe).catch(() => undefined);
}

function canOpenImage(src: string): boolean {
  return safeUrl(src) !== null || src.startsWith("data:image/");
}

export function openImage(src: string, alt: string): void {
  if (canOpenImage(src)) openPhoto({ uri: src, label: alt });
}

export function InlineText({ nodes, fontSize, codeBackground = colors.raised }: InlineTextProps) {
  return nodes.map((node, index) => (
    <InlineNode key={index} node={node} fontSize={fontSize} codeBackground={codeBackground} />
  ));
}

function InlineNode({ node, fontSize, codeBackground }: Omit<Required<InlineTextProps>, "nodes"> & { node: Inline }) {
  switch (node.kind) {
    case "text":
      return node.text;
    case "code": {
      const size: TextStyle = { fontSize: fontSize * INLINE_CODE_RATIO, backgroundColor: codeBackground };
      return <Text style={[styles.code, size]}>{node.text}</Text>;
    }
    case "link":
      return (
        <Text
          style={styles.link}
          onPress={() => openLink(node.url)}
          accessibilityRole="link"
          accessibilityLabel={plainText(node.children)}
        >
          <InlineText nodes={node.children} fontSize={fontSize} codeBackground={codeBackground} />
        </Text>
      );
    case "image":
      if (!canOpenImage(node.src)) return node.alt || "Image";
      return (
        <Text style={styles.link} onPress={() => openImage(node.src, node.alt)} accessibilityRole="link">
          {node.alt || "Image"}
        </Text>
      );
    default:
      return (
        <Text style={styles[node.kind]}>
          <InlineText nodes={node.children} fontSize={fontSize} codeBackground={codeBackground} />
        </Text>
      );
  }
}

const styles = StyleSheet.create({
  code: { ...exactMono, color: colors.bright },
  strong: { color: colors.bright, fontWeight: "600" },
  em: { fontStyle: "italic" },
  del: { color: colors.soft, textDecorationLine: "line-through" },
  link: {
    color: colors.bright,
    fontWeight: "500",
    textDecorationLine: "underline",
    textDecorationColor: tones.linkLine,
  },
});
