import { useEffect } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnUI } from "react-native-worklets";
import {
  A_STROKE,
  QUIET_LOOP_MS,
  settleOf,
  strokeOffset,
  WHOLE_PHASE,
  WORKING_LOOP_MS,
  X_STROKE,
  type MarkStroke,
} from "./markMotion";
import { easings } from "./motion";
import { colors } from "./theme";

const MARK_PATH =
  "M8.4 12L18.4 12L23.4 22L28.4 12L38.4 12L58.4 52L48.4 52L33.4 22L28.4 32L38.4 52L28.4 52L23.4 42L18.4 52L8.4 52L18.4 32Z";
const X_PATH = "M8.4 2L38.4 62";
const A_PATH = "M8.4 62L33.4 12L58.4 62";
const MARK_VIEW_BOX = "8.4 12 50 40";
const HEIGHT_RATIO = 0.8;
const STROKE_WIDTH = 8.944;
const MITER_LIMIT = 4;
const TRACE_OPACITY = 0.2;
const RESTING_OPACITY = 0.36;
const REST_DELAY_MS = 350;
const REST_FADE = { duration: 700, easing: easings.inOut };
const DEFAULT_WIDTH = 30;
const QUIET_WIDTH = 25;

const AnimatedPath = Animated.createAnimatedComponent(Path);
const pen = Easing.bezierFn(0.5, 0.06, 0.36, 1);

interface MarkProps {
  width?: number;
  color?: string;
}

interface WorkingMarkProps extends MarkProps {
  isWorking: boolean;
}

interface DrawnMarkProps extends MarkProps {
  progress: SharedValue<number>;
}

interface MarkStrokeProps {
  path: string;
  stroke: MarkStroke;
  color: string;
  progress: SharedValue<number>;
}

function MarkStrokePath({ path, stroke, color, progress }: MarkStrokeProps) {
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: strokeOffset(progress.get(), stroke, pen) }));
  return (
    <AnimatedPath
      d={path}
      stroke={color}
      strokeWidth={STROKE_WIDTH}
      strokeMiterlimit={MITER_LIMIT}
      strokeDasharray={[stroke.length, stroke.length]}
      animatedProps={animatedProps}
    />
  );
}

function DrawnMark({ width = DEFAULT_WIDTH, color = colors.bright, progress }: DrawnMarkProps) {
  return (
    <Svg width={width} height={width * HEIGHT_RATIO} viewBox={MARK_VIEW_BOX} fill="none" aria-hidden>
      <Path d={MARK_PATH} fill={color} opacity={TRACE_OPACITY} />
      <MarkStrokePath path={X_PATH} stroke={X_STROKE} color={color} progress={progress} />
      <MarkStrokePath path={A_PATH} stroke={A_STROKE} color={color} progress={progress} />
    </Svg>
  );
}

function loopFrom(progress: SharedValue<number>, start: number, durationMs: number): void {
  "worklet";
  progress.set(start);
  progress.set(withRepeat(withTiming(start + 1, { duration: durationMs, easing: Easing.linear }), -1));
}

export function ExarchMark({ width = DEFAULT_WIDTH, color = colors.bright }: MarkProps) {
  return (
    <Svg width={width} height={width * HEIGHT_RATIO} viewBox={MARK_VIEW_BOX} aria-hidden>
      <Path d={MARK_PATH} fill={color} />
    </Svg>
  );
}

export function WorkingMark({ isWorking, width, color }: WorkingMarkProps) {
  const isMotionReduced = useReducedMotion();
  const progress = useSharedValue(WHOLE_PHASE);
  const opacity = useSharedValue(isWorking ? 1 : RESTING_OPACITY);

  useEffect(() => {
    if (isMotionReduced) {
      progress.set(WHOLE_PHASE);
      opacity.set(isWorking ? 1 : RESTING_OPACITY);
      return;
    }
    if (isWorking) {
      scheduleOnUI(() => {
        "worklet";
        opacity.set(1);
        loopFrom(progress, progress.get(), WORKING_LOOP_MS);
      });
      return;
    }
    scheduleOnUI(() => {
      "worklet";
      const settled = settleOf(progress.get());
      progress.set(
        withTiming(settled.progress, { duration: settled.durationMs, easing: Easing.linear }, (isFinished) => {
          if (isFinished) opacity.set(withDelay(REST_DELAY_MS, withTiming(RESTING_OPACITY, REST_FADE)));
        }),
      );
    });
  }, [isWorking, isMotionReduced, progress, opacity]);

  useEffect(() => () => cancelAnimation(progress), [progress]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View style={fade}>
      <DrawnMark width={width} color={color} progress={progress} />
    </Animated.View>
  );
}

export function QuietMark({ width = QUIET_WIDTH, color = colors.mark }: MarkProps) {
  const isMotionReduced = useReducedMotion();
  const progress = useSharedValue(WHOLE_PHASE);

  useEffect(() => {
    if (isMotionReduced) return;
    const sharedPhase = (Date.now() % QUIET_LOOP_MS) / QUIET_LOOP_MS;
    scheduleOnUI(loopFrom, progress, sharedPhase, QUIET_LOOP_MS);
    return () => cancelAnimation(progress);
  }, [isMotionReduced, progress]);

  return <DrawnMark width={width} color={color} progress={progress} />;
}
