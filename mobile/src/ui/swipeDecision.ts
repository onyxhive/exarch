export const SWIPE_THRESHOLD = 92;

const FLICK_DISTANCE = 24;
const FLICK_SPEED = 500;
const RETURN_SPEED = 200;

export function isPastThreshold(offset: number): boolean {
  "worklet";
  return offset <= -SWIPE_THRESHOLD;
}

export function shouldCommitSwipe(offset: number, velocity: number): boolean {
  "worklet";
  if (isPastThreshold(offset)) return velocity < RETURN_SPEED;
  return offset < -FLICK_DISTANCE && velocity < -FLICK_SPEED;
}
