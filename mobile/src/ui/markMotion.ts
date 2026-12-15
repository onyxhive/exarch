export interface MarkStroke {
  readonly length: number;
  readonly drawnAt: number;
  readonly leavesAt: number;
  readonly goneAt: number;
  readonly lag: number;
}

export const X_STROKE: MarkStroke = { length: 67.1, drawnAt: 0.22, leavesAt: 0.56, goneAt: 0.8, lag: 0 };
export const A_STROKE: MarkStroke = { length: 111.8, drawnAt: 0.32, leavesAt: 0.6, goneAt: 0.99, lag: 0.16 };

export const WHOLE_PHASE = 0.52;
export const WORKING_LOOP_MS = 2800;
export const QUIET_LOOP_MS = 5200;

const PHASE_TOLERANCE = 0.001;
const LONG_REMAINDER = 0.45;
const CATCH_UP_RATE = 1.6;

function phaseOf(progress: number): number {
  "worklet";
  return ((progress % 1) + 1) % 1;
}

export function strokeOffset(progress: number, stroke: MarkStroke, pen: (portion: number) => number): number {
  "worklet";
  const phase = phaseOf(progress - stroke.lag);
  if (phase < stroke.drawnAt) return stroke.length * (1 - pen(phase / stroke.drawnAt));
  if (phase < stroke.leavesAt) return 0;
  if (phase < stroke.goneAt) {
    return -stroke.length * pen((phase - stroke.leavesAt) / (stroke.goneAt - stroke.leavesAt));
  }
  return -stroke.length;
}

export interface MarkSettle {
  readonly progress: number;
  readonly durationMs: number;
}

export function settleOf(progress: number): MarkSettle {
  "worklet";
  const end = Math.ceil(progress - WHOLE_PHASE - PHASE_TOLERANCE) + WHOLE_PHASE;
  const remaining = Math.max(0, end - progress);
  const rate = remaining > LONG_REMAINDER ? CATCH_UP_RATE : 1;
  return { progress: end, durationMs: (remaining * WORKING_LOOP_MS) / rate };
}
