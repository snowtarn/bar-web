import assert from "node:assert/strict";
import { test } from "node:test";
import { hasBoxesFor } from "../skirmish/map-startboxes.mjs";
import {
  drawnMap,
  offersQuick,
  QUICK_MAPS,
  roomToJoin,
  roomToMoveTo,
  staying,
} from "./quick-match.mjs";

const waiting = (id, extra = {}) => ({
  id,
  mode: "quick",
  shape: "1v1",
  kind: "computer",
  players: 1,
  playing: false,
  since: 100,
  ping: 20,
  ...extra,
});
const idOf = (room) => room?.id ?? null;
const moveTo = (rooms, id, kind = "computer") => roomToMoveTo(rooms, { id, kind });

test("a site offers a quick match when its list takes the shape", () => {
  assert.equal(offersQuick(["1v1"]), true);
  assert.equal(offersQuick([]), false);
});

test("every map of a quick match is on offer, has a place for each side and is a small download", () => {
  for (const map of QUICK_MAPS) {
    assert.ok(hasBoxesFor(map.name, 2), map.label);
    assert.ok(map.mb < 45, map.label);
  }
});

test("the host's map is drawn from all of them", () => {
  assert.equal(
    drawnMap(() => 0),
    QUICK_MAPS[0].name,
  );
  assert.equal(
    drawnMap(() => 0.999),
    QUICK_MAPS.at(-1).name,
  );
});

test("only a waiting quick match within reach is joined", () => {
  const joined = (extra) => idOf(roomToJoin([waiting("a", extra)], "computer"));
  assert.equal(joined({}), "a");
  assert.equal(joined({ ping: null }), "a", "an unknown distance");
  assert.equal(joined({ mode: undefined }), null);
  assert.equal(joined({ shape: "2v2" }), null);
  assert.equal(joined({ playing: true }), null);
  assert.equal(joined({ players: 2 }), null);
  assert.equal(joined({ ping: 300 }), null);
});

test("the same kind of device comes first, then who waited longest", () => {
  const rooms = [
    waiting("new-phone", { kind: "phone", since: 90 }),
    waiting("computer", { since: 10 }),
    waiting("old-phone", { kind: "phone", since: 50 }),
  ];
  assert.equal(idOf(roomToJoin(rooms, "phone")), "old-phone");
  assert.equal(idOf(roomToJoin(rooms, "computer")), "computer");
  assert.equal(idOf(roomToJoin(rooms.slice(0, 1), "computer")), "new-phone");
});

test("a room that did not take us is left out", () => {
  const rooms = [waiting("a"), waiting("b", { since: 200 })];
  assert.equal(idOf(roomToJoin(rooms, "computer", new Set(["a"]))), "b");
});

test("of two waiting rooms the computer's stays, then the older, then the lower id", () => {
  const stays = (a, b) => [idOf(staying(a, b)), idOf(staying(b, a))];
  const oldPhone = waiting("phone", { kind: "phone", since: 1 });
  assert.deepEqual(stays(oldPhone, waiting("computer")), ["computer", "computer"]);
  assert.deepEqual(stays(waiting("new"), waiting("old", { since: 1 })), ["old", "old"]);
  assert.deepEqual(stays(waiting("b"), waiting("a")), ["a", "a"]);
});

test("exactly one of two waiting hosts moves", () => {
  const rooms = [waiting("a"), waiting("b", { since: 200 })];
  assert.equal(moveTo(rooms, "a"), null);
  assert.equal(idOf(moveTo(rooms, "b")), "a");
});

test("a phone with another phone waiting leaves the computers alone", () => {
  const phone = (id, since) => waiting(id, { kind: "phone", since });
  const rooms = [waiting("computer"), phone("p1", 1), phone("p2", 2)];
  assert.equal(moveTo(rooms, "p1", "phone"), null);
  assert.equal(idOf(moveTo(rooms, "p2", "phone")), "p1");
  assert.equal(idOf(moveTo(rooms.slice(0, 2), "p1", "phone")), "computer");
});

test("the nearer of two rooms of the same kind is the one to meet", () => {
  const rooms = [
    waiting("own", { since: 9 }),
    waiting("far", { ping: 90, since: 1 }),
    waiting("near"),
  ];
  rooms[2].since = 5;
  assert.equal(idOf(moveTo(rooms, "own")), "near");
});

test("a host with someone in its room stays", () => {
  const other = waiting("other", { since: 1 });
  assert.equal(moveTo([other, waiting("own", { players: 2 })], "own"), null);
});

test("a host the list does not show moves to any waiting room", () => {
  const phone = waiting("phone", { kind: "phone", since: 900 });
  assert.equal(idOf(moveTo([phone], "own")), "phone");
  assert.equal(moveTo([], "own"), null);
});
