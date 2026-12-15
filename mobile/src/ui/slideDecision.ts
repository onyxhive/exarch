export type SlideIntent = "wait" | "start" | "fail";

interface FingerMove {
  readonly dx: number;
  readonly dy: number;
  readonly heldMs: number;
}

interface SlideMove {
  readonly distance: number;
  readonly speed: number;
  readonly width: number;
}

const START_DISTANCE = 18;
const START_SLOPE = 2;
const ALLOWED_DRIFT = 8;
const LONG_PRESS_MS = 400;

const CLOSE_RATIO = 1 / 3;
const FLICK_DISTANCE = 24;
const FLICK_SPEED = 500;
const RETURN_SPEED = 200;

const DRAWER_START_SLOPE = 2.25;
const SECOND_MS = 1000;
const SHORTEST_MS = 160;
const LONGEST_MS = 300;

export function slideIntent({ dx, dy, heldMs }: FingerMove): SlideIntent {
  "worklet";
  const drift = Math.abs(dy);
  if (heldMs >= LONG_PRESS_MS) return "fail";
  if (dx >= START_DISTANCE && dx >= drift * START_SLOPE) return "start";
  if (dx < -ALLOWED_DRIFT || drift > ALLOWED_DRIFT) return "fail";
  return "wait";
}

export function shouldClose({ distance, speed, width }: SlideMove): boolean {
  "worklet";
  if (speed <= -RETURN_SPEED) return false;
  if (distance >= width * CLOSE_RATIO) return true;
  return distance >= FLICK_DISTANCE && speed >= FLICK_SPEED;
}

export function slideOutMs({ distance, speed, width }: SlideMove): number {
  "worklet";
  if (speed <= 0) return LONGEST_MS;
  const matchingMs = ((width - distance) * DRAWER_START_SLOPE * SECOND_MS) / speed;
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, matchingMs));
}
