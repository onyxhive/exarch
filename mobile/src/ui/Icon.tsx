import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { colors, ICON_SIZE } from "./theme";

const STROKE_WIDTH = 1.8;

const FOLDER_PATH = "M3.5 7.5a2 2 0 0 1 2-2h3.7l2.3 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z";

const GLYPHS = {
  chevronDown: <Path d="m7 10 5 5 5-5" />,
  chevronRight: <Path d="m10 7 5 5-5 5" />,
  back: <Path d="m14.5 6-6 6 6 6" />,
  search: (
    <>
      <Circle cx={11} cy={11} r={6.5} />
      <Path d="m16 16 4 4" />
    </>
  ),
  more: (
    <>
      <Circle cx={5.5} cy={12} r={1.7} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={12} r={1.7} fill="currentColor" stroke="none" />
      <Circle cx={18.5} cy={12} r={1.7} fill="currentColor" stroke="none" />
    </>
  ),
  plus: <Path d="M12 5v14M5 12h14" />,
  bell: (
    <>
      <Path d="M12 4a5.5 5.5 0 0 0-5.5 5.5c0 3.8-1 5.6-1.9 6.7-.3.4 0 .9.4.9h14c.4 0 .7-.5.4-.9-.9-1.1-1.9-2.9-1.9-6.7A5.5 5.5 0 0 0 12 4z" />
      <Path d="M10 19.8a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  mic: (
    <>
      <Rect x={9} y={3} width={6} height={11.5} rx={3} />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </>
  ),
  arrowUp: <Path d="M12 19V5.5M6 11l6-6 6 6" />,
  stop: <Rect x={6.5} y={6.5} width={11} height={11} rx={2.5} fill="currentColor" stroke="none" />,
  close: <Path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  undo: <Path d="M8.5 5 4.5 9l4 4M5 9h9a5 5 0 0 1 0 10h-3.5" />,
  check: <Path d="m5.5 12.5 4.5 4.5 8.5-10" />,
  camera: (
    <>
      <Path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
      <Circle cx={12} cy={13} r={3.3} />
    </>
  ),
  image: (
    <>
      <Rect x={4} y={4.5} width={16} height={15} rx={3} />
      <Circle cx={9} cy={9.5} r={1.4} />
      <Path d="m5 17 4.5-4 3 2.5 3-3 4 3.5" />
    </>
  ),
  folder: <Path d={FOLDER_PATH} />,
  repo: <Path d={FOLDER_PATH} fill="currentColor" />,
  branch: (
    <>
      <Circle cx={7} cy={5.5} r={2} />
      <Circle cx={7} cy={18.5} r={2} />
      <Circle cx={17} cy={8.5} r={2} />
      <Path d="M7 7.5v9M17 10.5c0 3.5-5 3-9 5.5" />
    </>
  ),
  terminal: (
    <>
      <Rect x={3.5} y={5} width={17} height={14} rx={3} />
      <Path d="m7.5 9.5 2.5 2.5-2.5 2.5M12.5 15h4" />
    </>
  ),
  diff: <Path d="M12 4.5v8M8 8.5h8M8 18.5h8" />,
  file: <Path d="M6 5.5a2 2 0 0 1 2-2h5.5L18 8v10.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM13 3.5V8.5h5" />,
  clock: (
    <>
      <Circle cx={12} cy={12} r={8} />
      <Path d="M12 7.5V12l3 2" />
    </>
  ),
  pulse: <Path d="M3.5 12.5H8l2.5-7 3.5 13 2.5-6h4" />,
  chart: <Path d="M5 19v-5M12 19V5M19 19v-9" />,
  tune: (
    <>
      <Path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
      <Circle cx={15} cy={8} r={2.5} />
      <Circle cx={9} cy={16} r={2.5} />
    </>
  ),
  trash: <Path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7" />,
  pencil: <Path d="m5 19 1-4L16 5l3 3L9 18z" />,
  copy: (
    <>
      <Rect x={8.5} y={8.5} width={11} height={11} rx={2.5} />
      <Path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  bookmark: <Path d="M7 4.5h10V20l-5-4-5 4z" />,
  stack: (
    <>
      <Rect x={4} y={4.5} width={16} height={6} rx={2} />
      <Rect x={4} y={13.5} width={16} height={6} rx={2} />
      <Path d="M7.5 7.5h.01M7.5 16.5h.01" />
    </>
  ),
  arrowDown: <Path d="M12 5v13.5M6 13l6 6 6-6" />,
  desktop: (
    <>
      <Rect x={3.5} y={4} width={17} height={12} rx={2.5} />
      <Path d="M9 20h6M12 16v4" />
    </>
  ),
  laptop: (
    <>
      <Rect x={5} y={5} width={14} height={10} rx={2} />
      <Path d="M2.5 18.5h19" />
    </>
  ),
  server: (
    <>
      <Rect x={4} y={4} width={16} height={6.5} rx={2} />
      <Rect x={4} y={13.5} width={16} height={6.5} rx={2} />
      <Path d="M7.5 7.2h.01M7.5 16.7h.01M12 7.2h4.5M12 16.7h4.5" />
    </>
  ),
  folderPlus: (
    <>
      <Path d={FOLDER_PATH} />
      <Path d="M12 11v5M9.5 13.5h5" />
    </>
  ),
  layers: <Path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  steps: <Path d="M4 7l2 2 3-3M4 16l2 2 3-3M13 8h7M13 17h7" />,
  lock: (
    <>
      <Rect x={5} y={11} width={14} height={10} rx={2} />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  play: <Path d="M8 5.5v13l10.5-6.5L8 5.5z" />,
  minus: <Path d="M5 12h14" />,
  moreVertical: (
    <>
      <Circle cx={12} cy={5} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={12} r={1.5} fill="currentColor" stroke="none" />
      <Circle cx={12} cy={19} r={1.5} fill="currentColor" stroke="none" />
    </>
  ),
};

export type IconName = keyof typeof GLYPHS;

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function Icon({ name, size = ICON_SIZE, color = colors.foreground, strokeWidth = STROKE_WIDTH }: IconProps) {
  return (
    <View aria-hidden>
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        color={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {GLYPHS[name]}
      </Svg>
    </View>
  );
}
