import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryOf, withUnsent, type Outgoing } from "./outbox.ts";
import { isSavedMessageList, UnsentShelf } from "./unsentShelf.ts";

const PHOTO = { mediaType: "image/jpeg", dataBase64: "AAAA" };

function shelfOver(stored: Map<string, string>): UnsentShelf {
  return new UnsentShelf({
    read: (key) => {
      const parsed: unknown = JSON.parse(stored.get(key) ?? "null");
      return isSavedMessageList(parsed) ? parsed : null;
    },
    write: (key, messages) => stored.set(key, JSON.stringify(messages)),
    forget: (key) => stored.delete(key),
  });
}

function outgoing(id: string, change: Partial<Outgoing> = {}): Outgoing {
  return { id, text: `say ${id}`, images: [], isFailed: false, knownIds: new Set(), ...change };
}

function idsOf(messages: readonly Outgoing[]): string[] {
  return messages.map(({ id }) => id);
}

test("a message that fails after the chat was left is there on return, next to older ones", () => {
  const shelf = shelfOver(new Map());
  shelf.keep("c1", outgoing("a"));
  shelf.keep("c1", outgoing("b"));
  assert.deepEqual(idsOf(shelf.messagesIn("c1")), ["a", "b"]);
  assert.ok(shelf.messagesIn("c1").every(({ isFailed }) => isFailed));
  assert.deepEqual(shelf.messagesIn("c2"), []);
});

test("a chat that was opened again hears about the failure", () => {
  const shelf = shelfOver(new Map());
  let heard = 0;
  const leave = shelf.subscribe(() => {
    heard += 1;
  });
  shelf.keep("c1", outgoing("a"));
  leave();
  shelf.discard("c1", "a");
  assert.equal(heard, 1);
});

test("an unsent message survives a restart and still knows what came before it", () => {
  const stored = new Map<string, string>();
  shelfOver(stored).keep("c1", outgoing("a", { text: "go", knownIds: new Set(["old"]) }));
  const [restored] = shelfOver(stored).messagesIn("c1");
  const earlier = { id: "old", kind: "user", text: "go", time: "" } as const;
  assert.equal(restored.isFailed, true);
  assert.deepEqual(deliveryOf([restored], [earlier]).waiting, [restored]);
  assert.deepEqual(deliveryOf([restored], [earlier, { ...earlier, id: "new" }]).waiting, []);
});

test("photos stay in memory and never reach the phone cache", () => {
  const stored = new Map<string, string>();
  const shelf = shelfOver(stored);
  shelf.keep("c1", outgoing("photo", { images: [PHOTO] }));
  assert.deepEqual(shelf.messagesIn("c1")[0].images, [PHOTO]);
  assert.equal(stored.has("c1"), false);
});

test("discarding the last unsent message clears the phone cache", () => {
  const stored = new Map<string, string>();
  const shelf = shelfOver(stored);
  shelf.keep("c1", outgoing("a"));
  shelf.discard("c1", "a");
  assert.deepEqual(shelf.messagesIn("c1"), []);
  assert.equal(stored.has("c1"), false);
});

test("a broken saved list is ignored", () => {
  assert.deepEqual(shelfOver(new Map([["c1", '[{"id":1}]']])).messagesIn("c1"), []);
});

test("a failed message keeps its place among the ones still sending", () => {
  const failed = outgoing("b", { isFailed: true });
  const merged = withUnsent([outgoing("a"), outgoing("b"), outgoing("c")], [outgoing("older"), failed]);
  assert.deepEqual(idsOf(merged), ["older", "a", "b", "c"]);
  assert.equal(merged[2], failed);
});
