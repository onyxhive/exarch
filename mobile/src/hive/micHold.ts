export const SLIDE_TO_CANCEL_PX = 80;
export const MIN_VOICE_MS = 400;
const MISSING_VOICE_ERRORS = ["not allowed remotely", "unknown command"];

export type MicHold =
  | { phase: "idle" }
  | { phase: "recording"; startedAt: number; isCancelArmed: boolean }
  | { phase: "sending" };

export type MicInput =
  | { kind: "press"; at: number }
  | { kind: "slide"; dx: number }
  | { kind: "release"; at: number }
  | { kind: "cancel" }
  | { kind: "sent" };

export type MicEffect = "startRecording" | "sendRecording" | "discardRecording" | "none";

type RecordingMic = Extract<MicHold, { phase: "recording" }>;

export interface MicStep {
  hold: MicHold;
  effect: MicEffect;
}

export const IDLE_MIC: MicHold = { phase: "idle" };
const SENDING: MicHold = { phase: "sending" };

function step(hold: MicHold, effect: MicEffect): MicStep {
  return { hold, effect };
}

function released(hold: RecordingMic, at: number): MicStep {
  const isTooShort = at - hold.startedAt < MIN_VOICE_MS;
  if (hold.isCancelArmed || isTooShort) return step(IDLE_MIC, "discardRecording");
  return step(SENDING, "sendRecording");
}

function slid(hold: RecordingMic, dx: number): RecordingMic {
  const isCancelArmed = dx <= -SLIDE_TO_CANCEL_PX;
  return isCancelArmed === hold.isCancelArmed ? hold : { ...hold, isCancelArmed };
}

export function nextMicHold(hold: MicHold, input: MicInput): MicStep {
  if (input.kind === "sent") return step(hold.phase === "sending" ? IDLE_MIC : hold, "none");
  if (hold.phase === "idle") {
    return input.kind === "press"
      ? step({ phase: "recording", startedAt: input.at, isCancelArmed: false }, "startRecording")
      : step(hold, "none");
  }
  if (hold.phase === "sending") return step(hold, "none");
  switch (input.kind) {
    case "slide":
      return step(slid(hold, input.dx), "none");
    case "release":
      return released(hold, input.at);
    case "cancel":
      return step(IDLE_MIC, "discardRecording");
    case "press":
      return step(hold, "none");
  }
}

export function isMissingVoiceSupport(message: string): boolean {
  return MISSING_VOICE_ERRORS.some((missing) => message.startsWith(missing));
}
