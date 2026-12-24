import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import {
  HOLD_TO_TALK_MS,
  IDLE_SPACE_HOLD,
  nextSpaceHold,
  type SpaceHoldEffect,
  type SpaceHoldInput,
} from "./spaceHold";
import { VOICE_STATUS_EVENT, type VoiceStatus } from "./voice";

export type VoicePhase =
  | { kind: "idle" }
  | { kind: "recording"; startedAt: number }
  | { kind: "sending" }
  | { kind: "failed"; message: string };

export type VoiceDelivery = () => Promise<unknown>;

export interface SpaceToTalk {
  phase: VoicePhase;
  status: VoiceStatus | null;
  handleKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  handleKeyUp: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  handleBlur: () => void;
  toggleRecording: () => void;
}

const SPACE_KEY = " ";
const ESCAPE_KEY = "Escape";
const IDLE_PHASE: VoicePhase = { kind: "idle" };
const SUPPRESSED_EFFECTS: SpaceHoldEffect[] = ["suppressKey", "startRecording", "cancelRecording"];

function isPlainSpace(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  const hasModifier = event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;
  return event.key === SPACE_KEY && !hasModifier && !event.nativeEvent.isComposing;
}

function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function useVoiceStatus(): VoiceStatus | null {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => {
    void api.voiceStatus().then(setStatus, () => undefined);
    const subscription = listen<VoiceStatus>(VOICE_STATUS_EVENT, ({ payload }) => setStatus(payload));
    return () => void subscription.then((unlisten) => unlisten());
  }, []);
  return status;
}

export function useSpaceToTalk(deliver: VoiceDelivery | undefined, onRecordingStarted: () => void): SpaceToTalk | null {
  const hold = useRef(IDLE_SPACE_HOLD);
  const holdTimer = useRef<number | null>(null);
  const starting = useRef<Promise<void>>(Promise.resolve());
  const isClickRecording = useRef(false);
  const [phase, setPhase] = useState<VoicePhase>(IDLE_PHASE);
  const status = useVoiceStatus();

  useEffect(() => () => void api.cancelVoiceRecording().catch(() => undefined), []);

  function clearHoldTimer() {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  }

  function fail(error: unknown) {
    setPhase({ kind: "failed", message: failureText(error) });
  }

  function startRecording() {
    onRecordingStarted();
    beginRecording();
  }

  function beginRecording() {
    clearHoldTimer();
    setPhase({ kind: "recording", startedAt: Date.now() });
    void api.prepareVoice().catch(() => undefined);
    starting.current = api.startVoiceRecording();
    starting.current.catch((error: unknown) => {
      hold.current = IDLE_SPACE_HOLD;
      isClickRecording.current = false;
      fail(error);
    });
  }

  async function sendRecording(delivery: VoiceDelivery) {
    isClickRecording.current = false;
    setPhase({ kind: "sending" });
    try {
      await starting.current;
      await delivery();
      setPhase(IDLE_PHASE);
    } catch (error) {
      fail(error);
    }
  }

  async function cancelRecording() {
    isClickRecording.current = false;
    setPhase(IDLE_PHASE);
    await starting.current.catch(() => undefined);
    await api.cancelVoiceRecording().catch(fail);
  }

  function run(effect: SpaceHoldEffect, delivery: VoiceDelivery) {
    if (effect === "startRecording") startRecording();
    if (effect === "sendRecording") void sendRecording(delivery);
    if (effect === "cancelRecording") void cancelRecording();
  }

  function apply(input: SpaceHoldInput, delivery: VoiceDelivery): SpaceHoldEffect {
    const next = nextSpaceHold(hold.current, input);
    hold.current = next.hold;
    run(next.effect, delivery);
    return next.effect;
  }

  function scheduleHoldCheck(delivery: VoiceDelivery) {
    clearHoldTimer();
    holdTimer.current = window.setTimeout(
      () => apply({ kind: "held", at: performance.now() }, delivery),
      HOLD_TO_TALK_MS,
    );
  }

  if (!deliver) return null;
  const delivery = deliver;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (isClickRecording.current) return handleKeyWhileClickRecording(event);
    if (event.key === ESCAPE_KEY) {
      const effect = apply({ kind: "escape" }, delivery);
      if (effect === "none") return false;
      event.preventDefault();
      return true;
    }
    if (!isPlainSpace(event)) return false;
    const effect = apply({ kind: "spaceDown", isRepeat: event.repeat, at: performance.now() }, delivery);
    if (effect === "typeSpace") {
      if (phase.kind === "failed") setPhase(IDLE_PHASE);
      scheduleHoldCheck(delivery);
      return false;
    }
    if (SUPPRESSED_EFFECTS.includes(effect)) event.preventDefault();
    return effect !== "none";
  }

  function handleKeyWhileClickRecording(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (event.key === ESCAPE_KEY) {
      event.preventDefault();
      void cancelRecording();
      return true;
    }
    if (!isPlainSpace(event)) return false;
    event.preventDefault();
    return true;
  }

  function handleKeyUp(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== SPACE_KEY || isClickRecording.current) return;
    clearHoldTimer();
    apply({ kind: "spaceUp" }, delivery);
  }

  function handleBlur() {
    clearHoldTimer();
    apply({ kind: "blur" }, delivery);
  }

  function toggleRecording() {
    if (phase.kind === "sending") return;
    hold.current = IDLE_SPACE_HOLD;
    if (phase.kind === "recording") {
      void sendRecording(delivery);
      return;
    }
    beginRecording();
    isClickRecording.current = true;
  }

  return { phase, status, handleKeyDown, handleKeyUp, handleBlur, toggleRecording };
}
