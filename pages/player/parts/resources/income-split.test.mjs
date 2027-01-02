import assert from "node:assert/strict";
import { test } from "node:test";
import { comparesSides, incomeSmoother, sidesOf, splitOf } from "./income-split.mjs";

const COLOURS = ["blue", "red", "green"];

const playerOf = (side) => ({ player: side, side, colour: COLOURS[side] });
const economyOf = (side, income) => ({ side, metalIncome: income, energyIncome: 10 * income });

// Sides of one player each with these metal incomes, and ten times as much energy.
const sidesWith = (...incomes) =>
  sidesOf(
    incomes.map((_, side) => playerOf(side)),
    incomes.map((income, side) => economyOf(side, income)),
  );

const metalSplit = (...incomes) => splitOf(sidesWith(...incomes), "metal");
const firstIncome = (incomes) => incomes[0].metal;

test("each side has its share of the income, in its colour", () => {
  const { segments } = metalSplit(30, 10);
  assert.deepEqual(
    segments.map((s) => [s.label, s.colour, s.share]),
    [
      ["Team 1", "blue", 0.75],
      ["Team 2", "red", 0.25],
    ],
  );
});

test("two teams' percentages add up to 100, the higher one marked", () => {
  const { figures } = metalSplit(37.5, 62.5);
  assert.deepEqual(
    figures.map((f) => [f.text, f.leads]),
    [
      ["38%", false],
      ["62%", true],
    ],
  );
});

test("level teams are marked alike", () => {
  assert.deepEqual(
    metalSplit(20, 20).figures.map((f) => f.leads),
    [true, true],
  );
});

test("a side whose players are all out stays, with nothing", () => {
  const { segments } = splitOf(sidesOf([playerOf(0), playerOf(1)], [economyOf(0, 30)]), "metal");
  assert.deepEqual(
    segments.map((s) => s.share),
    [1, 0],
  );
});

test("of more than two teams only the leading one's percentage shows", () => {
  const { segments, figures } = metalSplit(10, 25, 15);
  assert.equal(segments.length, 3);
  assert.deepEqual(figures, [{ text: "50%", leads: true, colour: "red" }]);
});

test("no split before anyone earns", () => {
  assert.equal(metalSplit(0, 0), null);
});

test("a burst of income moves the mean by a little", () => {
  const smooth = incomeSmoother();
  smooth(sidesWith(10, 10), 10);
  const after = firstIncome(smooth(sidesWith(110, 10), 10.27));
  assert.ok(after > 10 && after < 20, `${after}`);
});

test("a seek either way takes the income as it is there", () => {
  const smooth = incomeSmoother();
  smooth(sidesWith(10, 10), 100);
  assert.equal(firstIncome(smooth(sidesWith(50, 10), 300)), 50);
  assert.equal(firstIncome(smooth(sidesWith(20, 10), 20)), 20);
});

test("sides are compared without fog, where there are two or more", () => {
  assert.equal(comparesSides(sidesWith(1, 1), { side: null }), true);
  assert.equal(comparesSides(sidesWith(1, 1), { side: 0 }), false);
  assert.equal(comparesSides(sidesWith(1), { side: null }), false);
});
