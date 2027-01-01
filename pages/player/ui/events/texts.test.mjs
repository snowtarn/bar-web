import assert from "node:assert/strict";
import { test } from "node:test";
import { itemText } from "./texts.mjs";

// Players 0 and 1 are on the first side, 2 on the second.
const names = {
  teamName: (team) => ["Ann", "Ben", "Cleo"][team],
  allyOf: (team) => (team < 2 ? 0 : 1),
  allyName: (ally) => `Team ${ally + 1}`,
};
const TANK = { shown: "Tank" };

const says = (item) => {
  const { who, what, detail } = itemText({ metal: 0, team: 0, ...item }, names);
  return [who === null ? "" : names.teamName(who), what, detail].filter(Boolean).join(" ");
};

test("a loss says who did it and with what", () => {
  const loss = { kind: "lost", unit: TANK };
  assert.equal(
    says({ ...loss, by: 2, byUnit: { shown: "Titan" } }),
    "Ann lost Tank to Cleo, Titan",
  );
  assert.equal(says({ ...loss, by: 0, byUnit: null }), "Ann lost Tank by their own side");
  assert.equal(says({ ...loss, by: null, byUnit: null }), "Ann lost Tank");
});

test("a fight says what each side lost, the harder hit first", () => {
  const shares = [
    { team: 0, units: 5, metal: 1000 },
    { team: 2, units: 30, metal: 11000 },
  ];
  const fight = { kind: "fight", team: undefined, units: 35, metal: 12000, shares };
  assert.equal(says(fight), "Fight, 35 units Team 2 lost 11k, Team 1 1.0k");
  assert.equal(itemText(fight, names).metal, "12k");
  assert.equal(says({ ...fight, units: 5, shares: [shares[0]] }), "Fight, 5 units");
});

test("a player's part in a fight is their own losses", () => {
  assert.equal(says({ kind: "fight", units: 1, shares: [] }), "Ann lost 1 unit in a fight");
  assert.equal(says({ kind: "fight", units: 13, shares: [] }), "Ann lost 13 units in a fight");
});

test("a gift goes to a mate, a capture comes from an enemy", () => {
  assert.equal(says({ kind: "given", to: 1, units: 1, unit: TANK }), "Ann gave Tank to Ben");
  assert.equal(says({ kind: "given", to: 1, units: 4, unit: TANK }), "Ann gave 4 units to Ben");
  assert.equal(says({ kind: "given", to: 2, units: 1, unit: TANK }), "Cleo captured Tank from Ann");
});

test("a flight says the transport and how long it took", () => {
  const flight = { kind: "flown", unit: TANK, units: 1, by: { shown: "Stork" }, frame: 300 };
  assert.equal(says({ ...flight, dropped: 900 }), "Ann flew Tank by Stork for 20 s");
  assert.equal(says({ ...flight, dropped: null }), "Ann flew Tank by Stork");
});

test("a build says when it is a player's first", () => {
  assert.equal(says({ kind: "built", unit: TANK, first: null }), "Ann built Tank");
  assert.equal(
    says({ kind: "built", unit: TANK, first: "nuke" }),
    "Ann built Tank first nuclear weapon",
  );
});
