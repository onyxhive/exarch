import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrowSequence,
  clampedFontSize,
  EarlyEvents,
  exitLabel,
  inputChunks,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  pageCall,
  parsePageMessage,
  withControl,
} from "./terminalSession.ts";

test("control turns letters and a few symbols into control characters and leaves the rest", () => {
  assert.equal(withControl("c"), "\x03");
  assert.equal(withControl("C"), "\x03");
  assert.equal(withControl("d"), "\x04");
  assert.equal(withControl("["), "\x1b");
  assert.equal(withControl("@"), "\x00");
  assert.equal(withControl("?"), "\x7f");
  assert.equal(withControl("1"), "1");
  assert.equal(withControl("ls"), "ls");
});

test("arrows follow the cursor key mode the running program asked for", () => {
  assert.equal(arrowSequence("up", false), "\x1b[A");
  assert.equal(arrowSequence("left", false), "\x1b[D");
  assert.equal(arrowSequence("down", true), "\x1bOB");
  assert.equal(arrowSequence("right", true), "\x1bOC");
});

test("long input is split into chunks without breaking an emoji in half", () => {
  assert.deepEqual(inputChunks(""), []);
  assert.deepEqual(inputChunks("abcdef", 4), ["abcd", "ef"]);
  assert.deepEqual(inputChunks("abc😀d", 4), ["abc", "😀d"]);
  assert.equal(inputChunks("x".repeat(10), 3).join(""), "x".repeat(10));
});

test("font size stays within readable bounds", () => {
  assert.equal(clampedFontSize(2), MIN_FONT_SIZE);
  assert.equal(clampedFontSize(99), MAX_FONT_SIZE);
  assert.equal(clampedFontSize(14.4), 14);
});

test("page calls encode their argument as a JSON literal", () => {
  assert.equal(pageCall("focus"), "window.exarchTerminal && window.exarchTerminal.focus();true;");
  assert.equal(
    pageCall("write", 'a"\n</script>'),
    'window.exarchTerminal && window.exarchTerminal.write("a\\"\\n</script>");true;',
  );
  assert.equal(pageCall("setFontSize", 15), "window.exarchTerminal && window.exarchTerminal.setFontSize(15);true;");
});

test("page messages are checked before they are trusted", () => {
  assert.deepEqual(parsePageMessage('{"type":"ready","cols":80,"rows":24}'), { type: "ready", cols: 80, rows: 24 });
  assert.deepEqual(parsePageMessage('{"type":"input","data":"ls\\r"}'), { type: "input", data: "ls\r" });
  assert.deepEqual(parsePageMessage('{"type":"cursorMode","isApplication":true}'), {
    type: "cursorMode",
    isApplication: true,
  });
  assert.deepEqual(parsePageMessage('{"type":"copy","text":"hi"}'), { type: "copy", text: "hi" });
  assert.equal(parsePageMessage('{"type":"resize","cols":0,"rows":24}'), null);
  assert.equal(parsePageMessage('{"type":"resize","cols":80.5,"rows":24}'), null);
  assert.equal(parsePageMessage('{"type":"input","data":5}'), null);
  assert.equal(parsePageMessage('{"type":"navigate"}'), null);
  assert.equal(parsePageMessage("not json"), null);
  assert.equal(parsePageMessage("null"), null);
});

test("an exit reads plainly whether or not it failed", () => {
  assert.equal(exitLabel(0), "The shell exited.");
  assert.equal(exitLabel(null), "The shell exited.");
  assert.equal(exitLabel(130), "The shell exited with code 130.");
});

test("events that beat the open reply are held for that terminal and dropped for others", () => {
  const early = new EarlyEvents();
  early.hold();
  early.addOutput({ terminalId: "t1", data: "$ " });
  early.addOutput({ terminalId: "t2", data: "other" });
  early.addOutput({ terminalId: "t1", data: "ls" });
  early.addExit({ terminalId: "t1", code: 0 });
  assert.equal(early.isHolding, true);
  assert.deepEqual(early.release("t1"), { output: "$ ls", exitCode: 0 });
  assert.equal(early.isHolding, false);
  early.hold();
  assert.deepEqual(early.release("t2"), { output: "", exitCode: undefined });
});
