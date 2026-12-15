import { use, type ReactNode } from "react";
import Svg, { Path } from "react-native-svg";
import type { TaskStatus } from "@desktop/types";
import { AwakeContext } from "@/hive/AwakeContext";
import { ExarchMark, QuietMark } from "./ExarchMark";
import { colors } from "./theme";

const GLYPH_SIZE = 24;

const BLOCKED = (
  <Path
    d="M16 4c7.7 0 13.5 4.8 13.5 11S23.7 26 16 26c-1.2 0-2.4-.1-3.5-.4L6.4 28.7c-.8.4-1.7-.3-1.5-1.2l.9-4.3C3.7 21.1 2.5 18.2 2.5 15 2.5 8.8 8.3 4 16 4z"
    fill={colors.call}
  />
);

const GLYPHS: Record<Exclude<TaskStatus, "running">, ReactNode> = {
  permission: BLOCKED,
  question: BLOCKED,
  review: (
    <Path
      d="M16 5.5c6.8 0 12 4.2 12 9.5s-5.2 9.5-12 9.5c-1.2 0-2.4-.1-3.5-.4L7 26.8l1-4.2C5.5 20.8 4 18.1 4 15c0-5.3 5.2-9.5 12-9.5z"
      stroke={colors.dim}
      strokeWidth={2.2}
      strokeLinejoin="round"
    />
  ),
  failed: <Path d="M9.5 9.5l13 13M22.5 9.5l-13 13" stroke={colors.bad} strokeWidth={3.2} strokeLinecap="round" />,
  done: (
    <Path
      d="m8.5 16.8 5 5 10-11.6"
      stroke={colors.dim}
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
};

export function StatusGlyph({ status, size = GLYPH_SIZE }: { status: TaskStatus; size?: number }) {
  const isAwake = use(AwakeContext);
  if (status === "running") return isAwake ? <QuietMark width={size} /> : <ExarchMark width={size} color={colors.mark} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      {GLYPHS[status]}
    </Svg>
  );
}
