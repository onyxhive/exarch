export const HOLD_TO_TALK_MS = 300;

export type SpaceHold =
  | { phase: "idle" }
  | { phase: "pressed"; since: number }
  | { phase: "recording" }
  | { phase: "cancelled" };

export type SpaceHoldInput =
  | { kind: "spaceDown"; isRepeat: boolean; at: number }
  | { kind: "held"; at: number }
  | { kind: "spaceUp" }
  | { kind: "escape" }
  | { kind: "blur" };

export type SpaceHoldEffect = "typeSpace" | "suppressKey" | "startRecording" | "sendRecording" | "cancelRecording" | "none";

export interface SpaceHoldStep {
  hold: SpaceHold;
  effect: SpaceHoldEffect;
}

export const IDLE_SPACE_HOLD: SpaceHold = { phase: "idle" };

const RECORDING: SpaceHold = { phase: "recording" };
const CANCELLED: SpaceHold = { phase: "cancelled" };

function step(hold: SpaceHold, effect: SpaceHoldEffect): SpaceHoldStep {
  return { hold, effect };
}

function isHeldLongEnough(hold: SpaceHold, at: number): boolean {
  return hold.phase === "pressed" && at - hold.since >= HOLD_TO_TALK_MS;
}

function isWaiting(hold: SpaceHold): boolean {
  return hold.phase === "idle" || hold.phase === "pressed";
}

function afterSpaceDown(hold: SpaceHold, isRepeat: boolean, at: number): SpaceHoldStep {
  if (isWaiting(hold) && !isRepeat) return step({ phase: "pressed", since: at }, "typeSpace");
  if (hold.phase === "idle") return step(hold, "none");
  if (isHeldLongEnough(hold, at)) return step(RECORDING, "startRecording");
  return step(hold, "suppressKey");
}

function afterSpaceUp(hold: SpaceHold): SpaceHoldStep {
  return step(IDLE_SPACE_HOLD, hold.phase === "recording" ? "sendRecording" : "none");
}

function afterInterruption(hold: SpaceHold, input: "escape" | "blur"): SpaceHoldStep {
  if (hold.phase === "recording") return step(input === "escape" ? CANCELLED : IDLE_SPACE_HOLD, "cancelRecording");
  if (hold.phase === "cancelled" && input === "escape") return step(hold, "suppressKey");
  return step(input === "blur" ? IDLE_SPACE_HOLD : hold, "none");
}

export function nextSpaceHold(hold: SpaceHold, input: SpaceHoldInput): SpaceHoldStep {
  switch (input.kind) {
    case "spaceDown":
      return afterSpaceDown(hold, input.isRepeat, input.at);
    case "held":
      return isHeldLongEnough(hold, input.at) ? step(RECORDING, "startRecording") : step(hold, "none");
    case "spaceUp":
      return afterSpaceUp(hold);
    case "escape":
    case "blur":
      return afterInterruption(hold, input.kind);
  }
}

export function withoutTypedSpace(text: string, caret: number): { text: string; caret: number } {
  if (caret <= 0 || text[caret - 1] !== " ") return { text, caret };
  return { text: text.slice(0, caret - 1) + text.slice(caret), caret: caret - 1 };
}
