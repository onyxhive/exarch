import assert from "node:assert/strict";
import { test } from "node:test";
import { FollowLatest } from "./followLatest.ts";

const NEAR_LATEST_PX = 80;

test("follows the newest message from the start", () => {
  assert.equal(new FollowLatest(NEAR_LATEST_PX).isFollowingLatest(), true);
});

test("stops following once the user scrolls away from the newest message", () => {
  const follow = new FollowLatest(NEAR_LATEST_PX);
  follow.userScrollStarted();
  follow.scrolled(40);
  assert.equal(follow.isFollowingLatest(), true);
  follow.scrolled(300);
  assert.equal(follow.isFollowingLatest(), false);
});

test("keeps following when content alone moves the list, such as older pages or the latest jump animating", () => {
  const follow = new FollowLatest(NEAR_LATEST_PX);
  follow.scrolled(900);
  assert.equal(follow.isFollowingLatest(), true);
});

test("stays away while content shifts the list, until the user scrolls back near the newest message", () => {
  const follow = new FollowLatest(NEAR_LATEST_PX);
  follow.userScrollStarted();
  follow.scrolled(500);
  follow.userScrollEnded();
  follow.scrolled(700);
  assert.equal(follow.isFollowingLatest(), false);
  follow.userScrollStarted();
  follow.scrolled(NEAR_LATEST_PX);
  assert.equal(follow.isFollowingLatest(), true);
});

test("resumes following after a jump to the newest message, even mid-scroll", () => {
  const follow = new FollowLatest(NEAR_LATEST_PX);
  follow.userScrollStarted();
  follow.scrolled(500);
  follow.jumpedToLatest();
  follow.scrolled(450);
  assert.equal(follow.isFollowingLatest(), true);
});

test("stops following when jumping to an older message, even while the jump starts near the newest", () => {
  const follow = new FollowLatest(NEAR_LATEST_PX);
  follow.jumpedAway();
  follow.scrolled(10);
  assert.equal(follow.isFollowingLatest(), false);
  follow.scrolled(900);
  follow.scrolled(20);
  assert.equal(follow.isFollowingLatest(), true);
});
