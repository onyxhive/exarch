import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HOLD_TO_TALK_MS,
  IDLE_SPACE_HOLD,
  nextSpaceHold,
  withoutTypedSpace,
  type SpaceHold,
  type SpaceHoldEffect,
  type SpaceHoldInput,
} from "../../../src/spaceHold.ts";

function play(inputs: SpaceHoldInput[]): { hold: SpaceHold; effects: SpaceHoldEffect[] } {
  let hold = IDLE_SPACE_HOLD;
  const effects: SpaceHoldEffect[] = [];
  for (const input of inputs) {
    const next = nextSpaceHold(hold, input);
    hold = next.hold;
    effects.push(next.effect);
  }
  return { hold, effects };
}

const down = (at: number, isRepeat = false): SpaceHoldInput => ({ kind: "spaceDown", isRepeat, at });
const UP: SpaceHoldInput = { kind: "spaceUp" };
const ESCAPE: SpaceHoldInput = { kind: "escape" };

test("a quick tap types one space and records nothing", () => {
  const { hold, effects } = play([down(0), UP]);
  assert.deepEqual(effects, ["typeSpace", "none"]);
  assert.deepEqual(hold, IDLE_SPACE_HOLD);
});

test("key repeats before the threshold are swallowed instead of typing more spaces", () => {
  const { effects } = play([down(0), down(HOLD_TO_TALK_MS - 1, true), UP]);
  assert.deepEqual(effects, ["typeSpace", "suppressKey", "none"]);
});

test("holding past the threshold starts recording and releasing sends it", () => {
  const { hold, effects } = play([down(0), down(HOLD_TO_TALK_MS, true), down(HOLD_TO_TALK_MS + 30, true), UP]);
  assert.deepEqual(effects, ["typeSpace", "startRecording", "suppressKey", "sendRecording"]);
  assert.deepEqual(hold, IDLE_SPACE_HOLD);
});

test("the hold timer starts recording even when the keyboard sends no repeats", () => {
  const early = play([down(100), { kind: "held", at: 100 + HOLD_TO_TALK_MS - 1 }]);
  assert.deepEqual(early.effects, ["typeSpace", "none"]);
  const late = play([down(100), { kind: "held", at: 100 + HOLD_TO_TALK_MS }, UP]);
  assert.deepEqual(late.effects, ["typeSpace", "startRecording", "sendRecording"]);
});

test("escape while recording cancels and the rest of the hold does nothing", () => {
  const { hold, effects } = play([down(0), down(HOLD_TO_TALK_MS, true), ESCAPE, down(400, true), ESCAPE, UP]);
  assert.deepEqual(effects, ["typeSpace", "startRecording", "cancelRecording", "suppressKey", "suppressKey", "none"]);
  assert.deepEqual(hold, IDLE_SPACE_HOLD);
});

test("escape outside a recording is left for the composer", () => {
  assert.deepEqual(play([ESCAPE]).effects, ["none"]);
  assert.deepEqual(play([down(0), ESCAPE]).effects, ["typeSpace", "none"]);
});

test("losing focus while recording cancels it and resets the hold", () => {
  const { hold, effects } = play([down(0), down(HOLD_TO_TALK_MS, true), { kind: "blur" }, UP]);
  assert.deepEqual(effects, ["typeSpace", "startRecording", "cancelRecording", "none"]);
  assert.deepEqual(hold, IDLE_SPACE_HOLD);
});

test("a fresh press after a lost key-up starts a new tap instead of recording", () => {
  const { effects } = play([down(0), down(5000)]);
  assert.deepEqual(effects, ["typeSpace", "typeSpace"]);
});

test("a repeat with no press before it is ignored", () => {
  assert.deepEqual(play([down(0, true)]).effects, ["none"]);
});

test("removes the space the hold typed just before the caret", () => {
  assert.deepEqual(withoutTypedSpace("fix it ", 7), { text: "fix it", caret: 6 });
  assert.deepEqual(withoutTypedSpace("a  b", 2), { text: "a b", caret: 1 });
  assert.deepEqual(withoutTypedSpace("ab", 1), { text: "ab", caret: 1 });
  assert.deepEqual(withoutTypedSpace("", 0), { text: "", caret: 0 });
});
