import { Platform } from "react-native";
import type { TaskStatus } from "@desktop/types";
import type { HiveStatus } from "@/hive/client";

const palette = {
  void: "#0b0c0d",
  base: "#1a1b1e",
  well: "#121316",
  sheet: "#222428",
  raised: "#27292d",
  raisedPressed: "#2f3136",
  float: "#33363b",
  floatPressed: "#3f4248",
  menu: "#3a3d43",
  menuPressed: "#484b52",
  control: "#383b41",
  sheetRaised: "#2d3035",
  stackFront: "#2b2d32",
  stackMiddle: "#25272b",
  stackBack: "#202225",
  fresh: "#4b4e55",
  bright: "#f7f7f5",
  text: "#d5d6d6",
  soft: "#a6a8ac",
  dim: "#909297",
  ink: "#121316",
  call: "#5dbcf6",
  good: "#7cc69b",
  bad: "#e58a8f",
};

export const colors = {
  ...palette,
  grabber: "#5b5e64",
  outline: "#53565c",
  tile: "#5b5d63",
  meter: "#8e9197",
  runningTitle: "#c9cacb",
  callOnBright: "#1173b0",
  backgroundClear: "rgba(26, 27, 30, 0)",
  brightPressed: "#dcdcda",
  destructive: "#f0a3a7",
  mark: "#a9abaf",
  selection: "rgba(247, 247, 245, 0.24)",
  window: palette.ink,
  background: palette.base,
  card: palette.raised,
  message: palette.raised,
  foreground: palette.bright,
  mutedForeground: palette.soft,
  secondaryLabel: palette.dim,
  placeholder: palette.soft,
  border: "rgba(255, 255, 255, 0.08)",
  input: "rgba(255, 255, 255, 0.13)",
  accent: "rgba(255, 255, 255, 0.04)",
  pressed: "rgba(255, 255, 255, 0.07)",
  scrim: "rgba(10, 11, 12, 0.62)",
  codeBackground: palette.well,
  inlineCode: "rgba(255, 255, 255, 0.1)",
  link: palette.bright,
  primary: palette.bright,
  primaryForeground: palette.ink,
  error: palette.bad,
  warning: palette.bright,
  approval: palette.call,
  inputRequest: palette.call,
  working: palette.soft,
  failed: palette.bad,
  success: palette.good,
  additionBackground: "rgba(124, 198, 155, 0.13)",
  deletionBackground: "rgba(229, 138, 143, 0.13)",
  claude: "#d97757",
};

export const fonts = {
  sans: Platform.OS === "ios" ? "Mona Sans VF" : "Mona Sans",
  display: Platform.OS === "ios" ? "Mona Sans VF" : "Mona Sans Display",
  mono: Platform.OS === "ios" ? "Mona Sans Mono VF" : "Mona Sans Mono",
};

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  gutter: 10,
  page: 20,
};

export const radii = {
  control: 16,
  card: 20,
  menu: 22,
  bubble: 24,
  request: 26,
  dock: 31,
  sheet: 34,
  pill: 999,
};

export const shadows = {
  raised: "inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 1px 2px rgba(0, 0, 0, 0.22), 0 6px 18px rgba(0, 0, 0, 0.2)",
  floating: "inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 2px 6px rgba(0, 0, 0, 0.28), 0 18px 44px rgba(0, 0, 0, 0.46)",
};

export const type = {
  caption: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 19 },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21 },
  reading: { fontFamily: fonts.sans, fontSize: 16.5, lineHeight: 27 },
  rowTitle: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 22 },
  action: { fontFamily: fonts.sans, fontSize: 17, lineHeight: 24 },
  title: { fontFamily: fonts.sans, fontSize: 17, lineHeight: 22, letterSpacing: -0.17 },
  subhead: { fontFamily: fonts.sans, fontSize: 18, lineHeight: 24, letterSpacing: -0.18 },
  headline: { fontFamily: fonts.sans, fontSize: 21, lineHeight: 28, letterSpacing: -0.34 },
  sheetTitle: { fontFamily: fonts.display, fontSize: 21, lineHeight: 30, letterSpacing: -0.38, fontWeight: "700" },
  pageTitle: { fontFamily: fonts.display, fontSize: 29, lineHeight: 36, letterSpacing: -0.73, fontWeight: "700" },
  workspaceTitle: { fontFamily: fonts.display, fontSize: 31, lineHeight: 38, letterSpacing: -0.78, fontWeight: "700" },
  code: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 21 },
  command: { fontFamily: fonts.mono, fontSize: 13.5, lineHeight: 22, letterSpacing: 0.34 },
} as const;

export const motion = {
  durations: {
    menuClose: 110,
    fadeOut: 140,
    press: 160,
    menuOpen: 190,
    slideOff: 200,
    fadeIn: 240,
    settle: 260,
    reorder: 340,
    page: 360,
  },
  curves: {
    out: [0.23, 1, 0.32, 1],
    inOut: [0.77, 0, 0.175, 1],
    drawer: [0.32, 0.72, 0, 1],
  },
} as const;

export const TOUCH_TARGET = 48;
export const BACK_GESTURE_EDGE = 24;

export const sizes = {
  compactControl: 36,
  statusRow: 44,
  listRow: 64,
  sheetHandle: 38,
  sheetInset: 22,
  roundButton: 46,
};
export const ICON_SIZE = 22;
export const SMALL_ICON_SIZE = 14;

export const STATUS_COLOR: Record<TaskStatus, string> = {
  permission: colors.approval,
  question: colors.inputRequest,
  review: colors.primary,
  running: colors.working,
  failed: colors.failed,
  done: colors.secondaryLabel,
};

export const STATUS_TEXT_COLOR: Record<TaskStatus, string> = {
  ...STATUS_COLOR,
  review: colors.foreground,
};

export const HIVE_STATUS_COLOR: Record<HiveStatus, string> = {
  connecting: colors.mutedForeground,
  online: colors.success,
  offline: colors.mutedForeground,
  restarting: colors.mutedForeground,
  unauthorized: colors.error,
  notAllowed: colors.error,
};

export const HIVE_STATUS_LABEL: Record<HiveStatus, string> = {
  connecting: "Connecting",
  online: "Online",
  offline: "Offline, retrying",
  restarting: "Restarting",
  unauthorized: "Token rejected",
  notAllowed: "Not recognized",
};
