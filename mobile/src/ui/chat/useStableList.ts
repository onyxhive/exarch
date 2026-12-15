import { useState } from "react";

function hasSameItems<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

export function useStableList<T>(next: readonly T[]): readonly T[] {
  const [held, setHeld] = useState(next);
  if (held === next || hasSameItems(held, next)) return held;
  setHeld(next);
  return next;
}
