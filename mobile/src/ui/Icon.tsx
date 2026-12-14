import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { colors, ICON_SIZE } from "./theme";

const STROKE_WIDTH = 1.75;

const GLYPHS = {
  chevronRight: <Path d="M9 6l6 6-6 6" />,
  chevronDown: <Path d="M6 9l6 6 6-6" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  arrowUp: <Path d="M12 19V5M6 11l6-6 6 6" />,
  arrowDown: <Path d="M12 5v14M6 13l6 6 6-6" />,
  layers: <Path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  check: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <Path d="M6 6l12 12M18 6L6 18" />,
  pencil: <Path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4" />,
  folder: <Path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />,
  steps: <Path d="M4 7l2 2 3-3M4 16l2 2 3-3M13 8h7M13 17h7" />,
  branch: (
    <>
      <Path d="M7 4v10M17 9c0 5-6 4-9.5 7.5" />
      <Circle cx={7} cy={18} r={2} />
      <Circle cx={17} cy={7} r={2} />
    </>
  ),
  stop: <Rect x={7} y={7} width={10} height={10} rx={2} fill="currentColor" stroke="none" />,
  file: <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5" />,
  diff: <Path d="M12 4v8M8 8h8M8 18h8" />,
  lock: (
    <>
      <Rect x={5} y={11} width={14} height={10} rx={2} />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  mic: <Path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v3" />,
  clock: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7v5l3 2" />
    </>
  ),
  play: <Path d="M8 5.5v13l10.5-6.5L8 5.5z" />,
  image: (
    <>
      <Rect x={3} y={4} width={18} height={16} rx={2} />
      <Circle cx={8.5} cy={9.5} r={1.5} />
      <Path d="M21 15l-5-5-10 10" />
    </>
  ),
  minus: <Path d="M5 12h14" />,
  more: (
    <>
      <Circle cx={5} cy={12} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={12} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={19} cy={12} r={1.5} fill="currentColor" stroke="none" />
    </>
  ),
  moreVertical: (
    <>
      <Circle cx={12} cy={5} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={12} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={19} r={1.5} fill="currentColor" stroke="none" />
    </>
  ),
  chart: <Path d="M5 20v-7M12 20V5M19 20v-10" />,
  terminal: (
    <>
      <Rect x={3} y={4} width={18} height={16} rx={2} />
      <Path d="M7 9l3 3-3 3M13 15h4" />
    </>
  ),
};

export type IconName = keyof typeof GLYPHS;

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export function Icon({ name, size = ICON_SIZE, color = colors.foreground }: IconProps) {
  return (
    <View aria-hidden>
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        color={color}
        strokeWidth={STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {GLYPHS[name]}
      </Svg>
    </View>
  );
}
