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
  placeholder: "#737373",
  border: "rgba(255, 255, 255, 0.08)",
  input: "rgba(255, 255, 255, 0.11)",
  accent: "rgba(255, 255, 255, 0.04)",
  codeBackground: "rgba(255, 255, 255, 0.035)",
  primary: "#3f6df2",
  primaryForeground: "#ffffff",
  error: "#f87171",
  approval: "#fcd34d",
  inputRequest: "#a5b4fc",
  working: "#7dd3fc",
  failed: "#fca5a5",
  success: "#34d399",
  claude: "#d97757",
};

export const fonts = {
  mono: "Menlo",
};

export const STATUS_COLOR: Record<TaskStatus, string> = {
  permission: colors.approval,
  question: colors.inputRequest,
  review: colors.primary,
  running: colors.working,
  failed: colors.failed,
  done: colors.mutedForeground,
};

export const HIVE_STATUS_COLOR: Record<HiveStatus, string> = {
  connecting: colors.approval,
  online: colors.success,
  offline: colors.mutedForeground,
  unauthorized: colors.error,
};

export const HIVE_STATUS_LABEL: Record<HiveStatus, string> = {
  connecting: "Connecting",
  online: "Online",
  offline: "Offline, retrying",
  unauthorized: "Token rejected",
};
