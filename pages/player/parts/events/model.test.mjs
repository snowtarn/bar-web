import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedEvents, EVENTS_FORMAT, EVENTS_VERSION } from "../../data/replay-events.mjs";
import { drawnPart, eventLists, itemsFor, latestAt, numbersAt, toldAt } from "./model.mjs";

const COM = 0;
const TANK = 1;
const TITAN = 2;
const units = [
  ["com", "Commander", 2700, "commander", 0],
  ["tank", "Tank", 600, "", 1],
  ["titan", "Titan", 13500, "", 3],
];

const listsOf = (lists) =>
  eventLists(checkedEvents({ format: EVENTS_FORMAT, version: EVENTS_VERSION, units, ...lists }));
const kinds = (items) => items.map((item) => item.kind);

const lost = (frame, unit, { team = 0, by = null } = {}) => [frame, team, unit, 10, 20, by, null];
const fight = (first, last, metal) => [first, last, 10, 20, [[0, 6, metal]]];

test("losses and fights are one list in order of time", () => {
  const { losses } = listsOf({ lost: [lost(500, TANK)], fights: [fight(300, 600, 2000)] });
  assert.deepEqual(kinds(losses), ["fight", "lost"]);
});

test("a commander's or a dear unit's loss is a highlight, a tank's is not", () => {
  const { highlights } = listsOf({ lost: [lost(1, COM), lost(2, TANK), lost(3, TITAN)] });
  assert.deepEqual(
    highlights.map((h) => h.unit.name),
    ["com", "titan"],
  );
});

test("only the dearest fights are highlights", () => {
  const fights = Array.from({ length: 12 }, (_, i) => fight(i * 100, i * 100 + 50, 4000 + i));
  const { highlights } = listsOf({ fights });
  assert.equal(highlights.length, 8);
  assert.equal(highlights[0].metal, 4004);
});

test("the game's first tier 2 factory is a highlight, the next player's is not", () => {
  const built = [0, 1].map((team) => [100 + team, team, TANK, 1, 1, "tier2-factory"]);
  assert.deepEqual(
    listsOf({ built }).highlights.map((h) => h.team),
    [0],
  );
});

test("a commander's flight is a highlight", () => {
  const flight = (unit) => [100, 0, unit, 1, TANK, 1, 1, 400, 9, 9];
  const { highlights, flown } = listsOf({ flown: [flight(COM), flight(TANK)] });
  assert.equal(flown.length, 2);
  assert.equal(highlights.length, 1);
});

test("a player's events are those they have a part in", () => {
  const { losses } = listsOf({
    lost: [lost(1, TANK, { team: 1 }), lost(2, TANK, { team: 2, by: 1 }), lost(3, TANK)],
  });
  assert.deepEqual(
    itemsFor(losses, 1).map((l) => l.frame),
    [1, 2],
  );
});

test("a fight of one player has only their losses", () => {
  const shares = [
    [0, 6, 2000],
    [1, 2, 500],
  ];
  const { losses } = listsOf({ fights: [[0, 90, 1, 1, shares]] });
  const [own] = itemsFor(losses, 1);
  assert.deepEqual([own.units, own.metal], [2, 500]);
  assert.deepEqual(itemsFor(losses, 2), []);
});

test("a small part in a fight is no row of a player's", () => {
  const { losses } = listsOf({ fights: [[0, 90, 1, 1, [[1, 1, 90]]]] });
  assert.deepEqual(itemsFor(losses, 1), []);
});

test("a fight is not told before it is over", () => {
  const { losses } = listsOf({ fights: [fight(300, 600, 2000)] });
  assert.equal(toldAt(losses, 599, { future: false }).length, 0);
  assert.equal(toldAt(losses, 600, { future: false }).length, 1);
  assert.equal(toldAt(losses, 0, { future: true }).length, 1);
});

test("the latest item is the last that began", () => {
  const items = [{ frame: 10 }, { frame: 20 }, { frame: 30 }];
  assert.equal(latestAt(items, 5), -1);
  assert.equal(latestAt(items, 25), 1);
});

test("a long list is drawn in part, around the moment shown", () => {
  assert.deepEqual(drawnPart(50, 49), { from: 0, to: 50 });
  assert.deepEqual(drawnPart(1000, 499), { from: 400, to: 600 });
  assert.deepEqual(drawnPart(1000, 499, { earlier: 1, later: 2 }), { from: 300, to: 800 });
});

test("the players' numbers are those of the last sample", () => {
  const team = { team: 4, metal: [0, 100], damage: [0, 50], killed: [0, 2], lost: [0, 1] };
  const stats = { frames: [0, 450], teams: [team] };
  assert.equal(numbersAt(stats, 449)[0].metal, 0);
  assert.deepEqual(numbersAt(stats, 900), [
    { team: 4, metal: 100, damage: 50, killed: 2, lost: 1 },
  ]);
});
