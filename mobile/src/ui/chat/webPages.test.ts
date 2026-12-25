import assert from "node:assert/strict";
import { test } from "node:test";
import { isOutsidePage, isOwnPage, videoPageOf } from "./webPages.ts";

const COLORS = { background: "#000", text: "#fff" };

test("keeps a shown page on itself", () => {
  assert.equal(isOwnPage("about:blank"), true);
  assert.equal(isOwnPage("about:srcdoc"), true);
  for (const url of [
    "https://example.com",
    "http://10.0.0.1",
    "intent://scan#Intent;end",
    "exarch://open",
    "tel:123",
    "market://details",
    "file:///data/a.html",
    "javascript:alert(1)",
    "",
  ]) {
    assert.equal(isOwnPage(url), false, url);
  }
});

test("notices a page that reached another site", () => {
  assert.equal(isOutsidePage("https://example.com"), true);
  assert.equal(isOutsidePage("HTTP://example.com"), true);
  assert.equal(isOutsidePage("about:blank"), false);
  assert.equal(isOutsidePage("data:text/html,a"), false);
});

test("plays the cached file by its name from its own folder", () => {
  const page = videoPageOf("file:///data/cache/chat-media/ab12.mp4", COLORS);
  assert.equal(page.baseUrl, "file:///data/cache/chat-media/");
  assert.match(page.html, /<video src="ab12\.mp4"/);
});

test("keeps an odd file name inside the video address", () => {
  const page = videoPageOf('file:///data/a"><script>.mp4', COLORS);
  assert.doesNotMatch(page.html, /<script>/);
  assert.match(page.html, /src="a%22%3E%3Cscript%3E\.mp4"/);
});
