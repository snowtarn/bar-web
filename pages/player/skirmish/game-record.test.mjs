import assert from "node:assert/strict";
import { test } from "node:test";
import { againAddress, gameAddress, newGameId } from "./game-record.mjs";

test("a game's id is twelve letters and digits", () => {
  assert.match(newGameId(), /^[0-9a-z]{12}$/);
});

test("a game's address carries its id; playing again drops it", () => {
  const here = "https://site.test/skirmish?map=Hooked";
  const game = gameAddress(here, "a1");
  assert.equal(game, "https://site.test/skirmish?map=Hooked&game=a1");
  assert.equal(againAddress(game), here);
});

test("playing again at once asks for a start; a new game drops it", () => {
  const game = "https://site.test/skirmish?map=Hooked&game=a1";
  const again = againAddress(game, { start: true });
  assert.equal(again, "https://site.test/skirmish?map=Hooked&start=1");
  assert.equal(againAddress(again), "https://site.test/skirmish?map=Hooked");
});
