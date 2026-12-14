import type { TaskStatus } from "@desktop/types";
import type { HiveStatus } from "@/hive/client";

export const colors = {
  window: "#000000",
  background: "#0e0e0e",
  card: "#111111",
  message: "#1e1e1e",
  foreground: "#f5f5f5",
  mutedForeground: "#a3a3a3",
  secondaryLabel: "#8f8f8f",
  placeholder: "#808080",
  border: "rgba(255, 255, 255, 0.08)",
  input: "rgba(255, 255, 255, 0.11)",
  accent: "rgba(255, 255, 255, 0.04)",
  pressed: "rgba(241, 243, 247, 0.08)",
  scrim: "rgba(0, 0, 0, 0.6)",
  codeBackground: "rgba(255, 255, 255, 0.035)",
  inlineCode: "rgba(245, 245, 245, 0.1)",
  link: "#60a5fa",
  primary: "#346bf1",
  primaryForeground: "#ffffff",
  error: "#f87171",
  approval: "#fcd34d",
  inputRequest: "#a5b4fc",
  working: "#7dd3fc",
  failed: "#fca5a5",
  success: "#34d399",
  additionBackground: "rgba(52, 211, 153, 0.12)",
  deletionBackground: "rgba(248, 113, 113, 0.12)",
  claude: "#d97757",
};

export const fonts = {
  mono: "Menlo",
};

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
};

export const radii = {
  control: 8,
  card: 12,
  bubble: 16,
  pill: 999,
};

export const type = {
  caption: { fontSize: 12, lineHeight: 16 },
  label: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 15, lineHeight: 21 },
  reading: { fontSize: 16, lineHeight: 24 },
  rowTitle: { fontSize: 16, lineHeight: 21 },
  title: { fontSize: 17, lineHeight: 22 },
  subhead: { fontSize: 18, lineHeight: 24 },
  headline: { fontSize: 20, lineHeight: 26 },
  code: { fontSize: 14, lineHeight: 20 },
};

export const TOUCH_TARGET = 48;

export const sizes = {
  compactControl: 36,
  statusRow: 44,
  listRow: 64,
  sheetHandle: 36,
};
export const ICON_SIZE = 20;
export const SMALL_ICON_SIZE = 14;

export const STATUS_COLOR: Record<TaskStatus, string> = {
  permission: colors.approval,
  question: colors.inputRequest,
  review: colors.primary,
  running: colors.working,
  failed: colors.failed,
  done: colors.mutedForeground,
};

export const STATUS_TEXT_COLOR: Record<TaskStatus, string> = {
  ...STATUS_COLOR,
  review: colors.foreground,
};

export const HIVE_STATUS_COLOR: Record<HiveStatus, string> = {
  connecting: colors.approval,
  online: colors.success,
  offline: colors.mutedForeground,
  restarting: colors.approval,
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
