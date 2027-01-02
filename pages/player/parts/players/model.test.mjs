import assert from "node:assert/strict";
import { test } from "node:test";
import { inkOn, listOf } from "./model.mjs";

const NAMES = ["Bob", "Carol", "Alice"];
const player = (i, more) => ({
  player: i,
  side: i < 2 ? 0 : 1,
  name: NAMES[i],
  colour: "#ff0000",
  out: false,
  camera: true,
  ai: false,
  ...more,
});
const economy = (i) => ({
  player: i,
  ...{ metal: 100 * (i + 1), metalStorage: 1000, metalIncome: 5, metalExpense: 2 },
  ...{ energy: 0, energyStorage: 0, energyIncome: 0, energyExpense: 0 },
  ...{ units: 3, killed: null, lost: null },
});

/** The list of Bob and Carol against Alice; `view` and `players` (by their index): what differs. */
function list({ view = {}, players = {}, hidden = [] } = {}) {
  const all = [0, 1, 2];
  return listOf({
    view: { player: null, side: null, chosen: null, ...view },
    players: { players: all.map((i) => player(i, players[i])), spectators: [{ name: "Watcher" }] },
    economy: {
      players: all.filter((i) => !hidden.includes(i)).map(economy),
      outOrHidden: hidden.map(economy),
    },
  });
}

test("players are numbered through, under their side", () => {
  const { sides, spectators } = list();
  assert.deepEqual(
    sides.map(({ label, rows }) => [label, ...rows.map((r) => `${r.number} ${r.name}`)]),
    [
      ["Team 1", "1 Bob", "2 Carol"],
      ["Team 2", "3 Alice"],
    ],
  );
  assert.deepEqual(spectators, ["Watcher"]);
});

test("a side's header sums its players' stores", () => {
  const { current, storage, fill } = list().sides[0].metal;
  assert.deepEqual({ current, storage, fill }, { current: 300, storage: 2000, fill: 0.15 });
});

test("players who are out or hidden by the fog keep their numbers", () => {
  const { sides } = list({ view: { side: 0 }, hidden: [2], players: { 2: { out: true } } });
  assert.deepEqual(
    sides.map(({ viewing, out }) => [viewing, out]),
    [
      [true, false],
      [false, true],
    ],
  );
  assert.equal(sides[1].rows[0].metal.current, 300);
});

test("the followed player is marked, an AI is named as one", () => {
  const { sides, following } = list({ view: { player: 1 }, players: { 0: { ai: true } } });
  assert.deepEqual(
    sides[0].rows.map((row) => [row.name, row.followed]),
    [
      ["Bob (AI)", false],
      ["Carol", true],
    ],
  );
  assert.equal(following, true);
});

test("a number is written in black on light colours and white on dark ones", () => {
  assert.equal(inkOn("#ffff00"), "#000");
  assert.equal(inkOn("#0000ff"), "#fff");
});
