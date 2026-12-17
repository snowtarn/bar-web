import assert from "node:assert/strict";
import { test } from "node:test";
import { giftLine, groupPlayers, nameOf } from "./phone-players-model.mjs";

const you = { team: 0, ally: 0, name: "You", mine: true };
const friend = { team: 2, ally: 0, name: "Friend" };
const foe = { team: 1, ally: 1, name: "Foe", ai: true, dead: true };

test("players are sorted into you, allies and enemies", () => {
  const groups = groupPlayers([foe, friend, you]);
  assert.equal(groups.mine, you);
  assert.deepEqual(groups.allies, [friend]);
  assert.deepEqual(groups.enemies, [foe]);
});

test("before the list has you, nobody is an ally", () => {
  assert.deepEqual(groupPlayers([friend]).allies, []);
});

test("an AI and a player who is out are marked in the name", () => {
  assert.equal(nameOf(foe), "Foe (AI) (out)");
  assert.equal(nameOf(friend), "Friend");
});

test("a gift is a line for the data source", () => {
  assert.equal(giftLine(friend, ["metal", 100]), "shareto 2 metal 100");
});
