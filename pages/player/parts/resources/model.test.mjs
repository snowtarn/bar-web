import assert from "node:assert/strict";
import { test } from "node:test";
import { chosenRow, commandersFor, resourceFigures } from "./model.mjs";

const stock = (current, storage, income = 0, expense = 0) => ({
  ...{ current, storage, income, expense },
});

const PLAYERS = ["Alice", "Bob", "Carol"].map((name, player) => ({ player, name, out: false }));

// Whose bars are shown when these players have an economy to tell.
function nameOnBars({ told = [0, 1, 2], out = [], asked = false, ...view }) {
  const players = PLAYERS.map((p) => ({ ...p, out: out.includes(p.player) }));
  const row = chosenRow(
    {
      view: { player: null, chosen: null, ...view },
      players: { players },
      economy: { players: told.map((player) => ({ player })) },
    },
    { asked },
  );
  return row?.name ?? null;
}

test("the bars follow the camera, then the player whose details are open", () => {
  assert.equal(nameOnBars({ player: 1, chosen: 2 }), "Bob");
  assert.equal(nameOnBars({ chosen: 2 }), "Carol");
});

test("no bars for a player the viewer did not choose, nor for one who is not told of", () => {
  assert.equal(nameOnBars({}), null);
  assert.equal(nameOnBars({ told: [0, 1], chosen: 2 }), null);
  assert.equal(nameOnBars({ told: [0, 1], player: 2, asked: true }), null);
});

test("a link that asks for the bars has the first player's until one is chosen", () => {
  assert.equal(nameOnBars({ told: [1, 2], asked: true }), "Bob");
  assert.equal(nameOnBars({ chosen: 2, asked: true }), "Carol");
  assert.equal(nameOnBars({ told: [0, 1], out: [2], chosen: 2, asked: true }), null);
  assert.equal(nameOnBars({ told: [], asked: true }), null);
});

test("the bars distinguish income and expense even when their net rounds to zero", () => {
  const { income, expense } = resourceFigures(stock(517.5, 1151, 8.4375, 8.125));
  assert.deepEqual([income, expense], ["+8.4/s", "−8.1/s"]);
});

test("the bars' line has what is left of the income", () => {
  const net = (income, expense) => resourceFigures(stock(0, 1000, income, expense)).net;
  assert.equal(net(8.4, 5.1), "+3.3");
  assert.equal(net(200, 1700), "−1.5k");
  assert.equal(net(2, 2.01), "+0.0");
});

test("the bars keep the first minutes' rates to a tenth, whole ones too", () => {
  const { income, expense } = resourceFigures(stock(0, 1000, 2, 1.31));
  assert.deepEqual([income, expense], ["+2.0/s", "−1.3/s"]);
  assert.equal(resourceFigures(stock(0, 1000, 99.96)).income, "+100/s");
});

test("the amount stored keeps its width as its digits change", () => {
  const texts = [7, 98, 517.5, 1000].map((n) => resourceFigures(stock(n, 1000)).stored);
  assert.deepEqual(texts, [
    "\u2007\u2007\u20077 / 1000",
    "\u2007\u200798 / 1000",
    "\u2007518 / 1000",
    "1000 / 1000",
  ]);
});

const GAME = {
  commanders: 9,
  sides: [
    { side: 0, commanders: 4 },
    { side: 1, commanders: 3 },
  ],
};

test("commanders are counted for the player shown, or else for the chosen fog", () => {
  const counts = (side, row) => commandersFor({ view: { side }, game: GAME }, row);
  assert.deepEqual(counts(null, { side: 1 }), { allies: 3, enemies: 6 });
  assert.deepEqual(counts(0, null), { allies: 4, enemies: 5 });
  assert.equal(counts(null, null), null);
});
