import type { TextStyle } from "react-native";
import { colors, fonts, type } from "../theme";
import type { CodeTone } from "./markdown/codePaint";

export const tones = {
  reading: "#e3e3e1",
  code: "#c6c8ca",
  codeFooter: "#1d1f22",
  codeKeyword: colors.bright,
  codeString: "#a3c9b3",
  codeNumber: "#b7bfd6",
  addedLine: "#dff0e6",
  removedLine: "#f2dcdd",
  quoteBar: "#4d5056",
  linkLine: "#82858b",
  taskOutline: "#74777d",
  taskDone: "#c9cacc",
  choiceOutline: "#6d7077",
  tableBackground: "#222428",
  problemText: "#f0c4c6",
  viewer: "#0e0f11",
  rule: "rgba(255, 255, 255, 0.13)",
  cellCode: "rgba(255, 255, 255, 0.08)",
};

export const CODE_TONES: Readonly<Record<CodeTone, { color: string; fontWeight?: "600" }>> = {
  plain: { color: tones.code },
  keyword: { color: tones.codeKeyword, fontWeight: "600" },
  string: { color: tones.codeString },
  number: { color: tones.codeNumber },
  comment: { color: colors.dim },
};

export const chatType = {
  say: { ...type.reading, color: tones.reading },
  heading1: { ...type.headline, color: colors.bright, fontWeight: "700" },
  heading2: { ...type.subhead, fontSize: 18.5, lineHeight: 25, color: colors.bright, fontWeight: "600" },
  heading3: { ...type.reading, lineHeight: 24, color: colors.bright, fontWeight: "600" },
  bubble: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 24, color: colors.bright },
  compose: { ...type.action, color: colors.bright },
  composeLarge: { fontFamily: fonts.sans, fontSize: 20, lineHeight: 28, color: colors.bright },
} as const;

export const exactMono: TextStyle = {
  fontFamily: fonts.mono,
  fontVariant: ["no-common-ligatures", "no-contextual"],
};

export const INLINE_CODE_RATIO = 0.875;

export const chatSizes = {
  threadInset: 20,
  wideOutset: 8,
  composerButton: 48,
  dockGap: 10,
  minFoot: 12,
  threadAir: 24,
  latestButton: 40,
  nearLatest: 80,
  slimAfter: 150,
};
