import assert from "node:assert/strict";
import { test } from "node:test";
import { choicesFrom, startsAtOnce } from "../skirmish/choices.mjs";
import {
  againAddress,
  choiceProblem,
  choicesOf,
  choiceText,
  downloadMb,
  paramsOf,
} from "./choice.mjs";

test("a page's choice is the skirmish page's own address", () => {
  const params = paramsOf({ map: "hooked", players: "1v1", difficulty: null });
  assert.equal(`${params}`, "map=hooked&teams=1v1");
  assert.equal(paramsOf({}).size, 0);
});

test("the AI's difficulty is every AI's", () => {
  const { teams } = choicesOf({ players: "2v2", difficulty: "hard" });
  assert.deepEqual(
    teams.map(({ team, ai }) => `${team} ${ai}`),
    ["0 barb-hard", "1 barb-hard", "1 barb-hard"],
  );
});

test("what nobody can play is refused with the reason", () => {
  assert.equal(choiceProblem({ map: "pinewood", players: "1v1", difficulty: "easy" }), null);
  assert.equal(choiceProblem({ map: "moon" }), 'map: "moon" is not known');
  assert.equal(choiceProblem({ players: "3v9" }), 'players: "3v9" is not known');
  assert.match(choiceProblem({ map: "hooked", players: "ffa" }), /no start boxes for 4/);
});

test("the choice in words", () => {
  assert.equal(choiceText({}), null);
  assert.equal(choiceText({ map: "hooked" }), "1v1 on Hooked, beginner AI");
});

test("the same game again has an address that starts it at once", () => {
  const choices = choicesOf({ map: "hooked", players: "2v2", difficulty: "easy" });
  const { searchParams } = new URL(againAddress("/embed/skirmish", choices), "http://x");
  assert.ok(startsAtOnce(searchParams));
  assert.deepEqual(choicesFrom(searchParams, null), choices);
});

test("a map that comes whole adds its size to the download", () => {
  assert.equal(downloadMb({ map: null }), 100);
  assert.equal(downloadMb({ map: "pinewood" }), 100);
  assert.equal(downloadMb({ map: "hooked" }), 120);
});
