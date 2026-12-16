export type WheelIntent = "wait" | "start" | "fail";

interface FingerMove {
  readonly dx: number;
  readonly dy: number;
  readonly heldMs: number;
}

interface WheelDrag {
  readonly start: number;
  readonly moved: number;
  readonly base: number;
  readonly count: number;
}

interface WheelRelease {
  readonly distance: number;
  readonly speed: number;
  readonly touchMs: number;
  readonly rowHeight: number;
  readonly base: number;
  readonly count: number;
}

const START_DISTANCE = 8;
const START_SLOPE = 1.2;
const ALLOWED_DRIFT = 10;
const LONG_PRESS_MS = 400;

const RESISTED_LIMIT = 0.36;
const RESISTED_SLOWNESS = 2;

const TURN_RATIO = 0.4;
const FLICK_DISTANCE = 4;
const FLICK_SPEED = 250;
const QUICK_TOUCH_MS = 220;
const RETURN_SPEED = 200;

export function wheelIntent({ dx, dy, heldMs }: FingerMove): WheelIntent {
  "worklet";
  const moved = Math.abs(dy);
  const drift = Math.abs(dx);
  if (heldMs >= LONG_PRESS_MS) return "fail";
  if (moved >= START_DISTANCE && moved >= drift * START_SLOPE) return "start";
  return drift > ALLOWED_DRIFT ? "fail" : "wait";
}

function resisted(excess: number): number {
  "worklet";
  return (RESISTED_LIMIT * excess) / (excess + RESISTED_LIMIT * RESISTED_SLOWNESS);
}

export function wheelPosition({ start, moved, base, count }: WheelDrag): number {
  "worklet";
  const wanted = start + moved;
  const lowest = Math.max(0, base - 1);
  const highest = Math.min(count - 1, base + 1);
  if (wanted < lowest) return lowest - resisted(lowest - wanted);
  if (wanted > highest) return highest + resisted(wanted - highest);
  return wanted;
}

export function wheelStop({ distance, speed, touchMs, rowHeight, base, count }: WheelRelease): number {
  "worklet";
  const direction = Math.sign(distance);
  const reach = Math.abs(distance);
  const speedAlong = speed * direction;
  const isPulledBack = speedAlong <= -RETURN_SPEED;
  const isFlicked = reach >= FLICK_DISTANCE && (touchMs <= QUICK_TOUCH_MS || speedAlong >= FLICK_SPEED);
  const isTurned = !isPulledBack && (isFlicked || reach >= rowHeight * TURN_RATIO);
  return isTurned ? Math.min(count - 1, Math.max(0, base + direction)) : base;
}
