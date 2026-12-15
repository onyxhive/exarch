import assert from "node:assert/strict";
import { test } from "node:test";
import { elapsedLabel, voicePreparationLabel } from "../../../src/voice.ts";
import {
  IDLE_MIC,
  isMissingVoiceSupport,
  MIN_VOICE_MS,
  nextMicHold,
  SLIDE_TO_CANCEL_PX,
  type MicEffect,
  type MicHold,
  type MicInput,
} from "./micHold.ts";

function play(inputs: MicInput[]): { hold: MicHold; effects: MicEffect[] } {
  let hold = IDLE_MIC;
  const effects: MicEffect[] = [];
  for (const input of inputs) {
    const next = nextMicHold(hold, input);
    hold = next.hold;
    effects.push(next.effect);
  }
  return { hold, effects };
}

const press = (at = 0): MicInput => ({ kind: "press", at });
const release = (at: number): MicInput => ({ kind: "release", at });
const slide = (dx: number): MicInput => ({ kind: "slide", dx });

test("press and hold records and releasing sends, then waits for the hive", () => {
  const { hold, effects } = play([press(), release(MIN_VOICE_MS)]);
  assert.deepEqual(effects, ["startRecording", "sendRecording"]);
  assert.deepEqual(hold, { phase: "sending" });
  assert.deepEqual(nextMicHold(hold, { kind: "sent" }).hold, IDLE_MIC);
});

test("a tap keeps recording without a finger, and the next tap sends", () => {
  const { hold, effects } = play([press(), release(MIN_VOICE_MS - 1), slide(-200), press(5000), release(5050)]);
  assert.deepEqual(effects, ["startRecording", "none", "none", "sendRecording", "none"]);
  assert.deepEqual(hold, { phase: "sending" });
});

test("cancelling a recording that was started with a tap discards it", () => {
  const { hold, effects } = play([press(), release(10), { kind: "cancel" }]);
  assert.deepEqual(effects, ["startRecording", "none", "discardRecording"]);
  assert.deepEqual(hold, IDLE_MIC);
});

test("sliding left far enough arms cancel and releasing then discards", () => {
  const { hold, effects } = play([press(), slide(-SLIDE_TO_CANCEL_PX), release(5000)]);
  assert.deepEqual(effects, ["startRecording", "none", "discardRecording"]);
  assert.deepEqual(hold, IDLE_MIC);
});

test("small slides keep the same hold so the screen does not redraw", () => {
  const recording = nextMicHold(IDLE_MIC, press()).hold;
  assert.equal(nextMicHold(recording, slide(-10)).hold, recording);
});

test("sliding back before release disarms cancel and still sends", () => {
  const { effects } = play([press(), slide(-SLIDE_TO_CANCEL_PX - 10), slide(-10), release(5000)]);
  assert.deepEqual(effects, ["startRecording", "none", "none", "sendRecording"]);
});

test("tapping the cancel button discards the recording at once", () => {
  const { hold, effects } = play([press(), { kind: "cancel" }, release(5000)]);
  assert.deepEqual(effects, ["startRecording", "discardRecording", "none"]);
  assert.deepEqual(hold, IDLE_MIC);
});

test("ignores presses while a clip is still being sent", () => {
  const { hold, effects } = play([press(), release(MIN_VOICE_MS), press(9000), { kind: "cancel" }]);
  assert.deepEqual(effects, ["startRecording", "sendRecording", "none", "none"]);
  assert.deepEqual(hold, { phase: "sending" });
});

test("shows elapsed time as minutes and zero-padded seconds", () => {
  assert.equal(elapsedLabel(0), "0:00");
  assert.equal(elapsedLabel(7_900), "0:07");
  assert.equal(elapsedLabel(65_000), "1:05");
  assert.equal(elapsedLabel(-5), "0:00");
});

test("shows download progress only while the voice model is downloading", () => {
  const downloading = { state: "downloading", model: "base", receivedBytes: 37, totalBytes: 100 } as const;
  assert.equal(voicePreparationLabel(downloading), "Preparing voice 37%");
  assert.equal(voicePreparationLabel({ ...downloading, totalBytes: 0 }), "Preparing voice 0%");
  assert.equal(voicePreparationLabel({ ...downloading, receivedBytes: 150 }), "Preparing voice 100%");
  assert.equal(voicePreparationLabel({ state: "ready", model: "base" }), null);
  assert.equal(voicePreparationLabel(null), null);
});

test("treats an older hive that lacks the voice commands as having no voice", () => {
  assert.equal(isMissingVoiceSupport("not allowed remotely"), true);
  assert.equal(isMissingVoiceSupport("unknown command: voice_status"), true);
  assert.equal(isMissingVoiceSupport("invalid input: the voice clip has no sound"), false);
  assert.equal(isMissingVoiceSupport("The hive is not connected"), false);
});
