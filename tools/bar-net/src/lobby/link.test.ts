import assert from "node:assert/strict";
import { test } from "node:test";
import { LineLink } from "./link.ts";

function link(): { link: LineLink; trips: number[] } {
  const made = new LineLink({ write: () => {}, end: () => {} }, () => {});
  const trips: number[] = [];
  made.onRoundTrip = (ms) => trips.push(ms);
  return { link: made, trips };
}

test("each PONG times the oldest PING still unanswered", () => {
  const { link: l, trips } = link();
  l.send("PING");
  l.send("PING");
  l.received("PONG\n", 5);
  l.received("PO", 2);
  l.received("NG\n", 3);
  l.close();
  assert.equal(trips.length, 2);
  assert.ok(trips.every((ms) => ms >= 0));
});

test("a PONG without a PING of ours is not timed, and is still read", async () => {
  const { link: l, trips } = link();
  l.received("PONG\n", 5);
  assert.equal(trips.length, 0);
  assert.equal((await l.next())?.command, "PONG");
  l.close();
});
