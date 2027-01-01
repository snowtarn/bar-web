import assert from "node:assert/strict";
import { test } from "node:test";
import { comparesTeams, incomeSmoother, splitOf } from "./income-split.mjs";

const COLOURS = ["blue", "red", "green"];

const playerRow = (income, extra = {}) => ({
  dead: false,
  metal: { income },
  energy: { income: 10 * income },
  ...extra,
});

// An overview of ally teams with these metal incomes, and ten times as much energy.
const overviewOf = (...incomes) => ({
  viewingAll: true,
  allyTeams: incomes.map((income, allyTeam) => ({
    allyTeam,
    label: `Team ${allyTeam + 1}`,
    rows: [playerRow(income, { colour: COLOURS[allyTeam] })],
  })),
});

const metalSplit = (...incomes) => splitOf(incomeSmoother()(overviewOf(...incomes), 0), "metal");
const firstIncome = (incomes) => incomes[0].metal;

test("each ally team has its share of the income, in its colour", () => {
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

test("a player who is out no longer counts for the team", () => {
  const overview = overviewOf(30, 10);
  overview.allyTeams[1].rows.push(playerRow(500, { dead: true }));
  const { segments } = splitOf(incomeSmoother()(overview, 0), "metal");
  assert.equal(segments[1].share, 0.25);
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
  smooth(overviewOf(10, 10), 300);
  const after = firstIncome(smooth(overviewOf(110, 10), 308));
  assert.ok(after > 10 && after < 20, `${after}`);
});

test("a seek either way takes the income as it is there", () => {
  const smooth = incomeSmoother();
  smooth(overviewOf(10, 10), 3000);
  assert.equal(firstIncome(smooth(overviewOf(50, 10), 9000)), 50);
  assert.equal(firstIncome(smooth(overviewOf(20, 10), 600)), 20);
});

test("teams are compared with spoilers on and no fog, where there are two or more", () => {
  const both = { shown: true, spoilers: true };
  assert.equal(comparesTeams(overviewOf(1, 1), both), true);
  assert.equal(comparesTeams(overviewOf(1, 1), { ...both, spoilers: false }), false);
  assert.equal(comparesTeams(overviewOf(1, 1), { ...both, shown: false }), false);
  assert.equal(comparesTeams({ ...overviewOf(1, 1), viewingAll: false }, both), false);
  assert.equal(comparesTeams(overviewOf(1), both), false);
});
