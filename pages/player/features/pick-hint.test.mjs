import assert from "node:assert/strict";
import { test } from "node:test";
import { hasCommander, PICK_HINT_KEY, pickHint, WAIT_MS } from "./pick-hint.mjs";

const COMMANDER = 7;
const LAB = 8;

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
}

// A game in which BAR has selected the commander.
function begun(storage = memoryStorage()) {
  const hint = pickHint(storage);
  assert.equal(hint.shows([], 0), false);
  assert.equal(hint.shows([COMMANDER], 0), false);
  return hint;
}

test("the hint shows a while after the commander was let go", () => {
  const hint = begun();
  assert.equal(hint.shows([], 1000), false);
  assert.equal(hint.shows([], 1000 + WAIT_MS), true);
});

test("it is not due before BAR selects the commander", () => {
  assert.equal(pickHint(memoryStorage()).shows([], WAIT_MS * 2), false);
});

test("it is gone for good once the player picks the commander again", () => {
  const storage = memoryStorage();
  const hint = begun(storage);
  hint.shows([], 0);
  assert.equal(hint.shows([COMMANDER], WAIT_MS), false);
  assert.equal(hint.done, true);
  assert.equal(storage.getItem(`bar-web.${PICK_HINT_KEY}`), "done");
  assert.equal(pickHint(storage).done, true);
});

test("a player who picks another unit needs no hint", () => {
  const hint = begun();
  hint.shows([LAB], 0);
  assert.equal(hint.done, true);
});

test("only the player's own living commander counts", () => {
  const withUnit = (team, def) => ({
    units: { ids: () => [1], team: () => team, def: () => def },
    unitDefs: [{ commander: true }, { commander: false }],
  });
  assert.equal(hasCommander(withUnit(0, 0), 0), true);
  assert.equal(hasCommander(withUnit(1, 0), 0), false);
  assert.equal(hasCommander(withUnit(0, 1), 0), false);
});
