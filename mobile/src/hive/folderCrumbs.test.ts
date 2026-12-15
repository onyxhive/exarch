import assert from "node:assert/strict";
import { test } from "node:test";
import { folderCrumbs, folderName, parentFolder, shortPath } from "./folderCrumbs.ts";

const HOME = "/Users/sam";

test("folders inside the home folder start at the tilde", () => {
  assert.deepEqual(folderCrumbs("/Users/sam/code/app", HOME), [
    { label: "~", path: HOME },
    { label: "code", path: "/Users/sam/code" },
    { label: "app", path: "/Users/sam/code/app" },
  ]);
  assert.deepEqual(folderCrumbs(HOME, HOME), [{ label: "~", path: HOME }]);
});

test("other folders start at the root", () => {
  assert.deepEqual(folderCrumbs("/srv/apps", HOME), [
    { label: "/", path: "/" },
    { label: "srv", path: "/srv" },
    { label: "apps", path: "/srv/apps" },
  ]);
  assert.deepEqual(folderCrumbs("/", null), [{ label: "/", path: "/" }]);
  assert.equal(folderCrumbs("/Users/samantha", HOME)[0].label, "/");
});

test("names, parents and short paths", () => {
  assert.equal(folderName("/srv/apps"), "apps");
  assert.equal(folderName("/"), "/");
  assert.equal(parentFolder("/srv/apps"), "/srv");
  assert.equal(parentFolder("/srv"), "/");
  assert.equal(shortPath("/Users/sam/code", HOME), "~/code");
  assert.equal(shortPath("/srv/apps", HOME), "/srv/apps");
});
