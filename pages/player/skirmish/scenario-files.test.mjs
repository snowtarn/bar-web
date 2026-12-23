import assert from "node:assert/strict";
import { test } from "node:test";
import { loadScenario } from "./scenario-files.mjs";
import { SCENARIO_FILE } from "./scenario-fixture.mjs";

const filesWith = (text) => async () => new TextEncoder().encode(text);

test("a scenario is read from the game's file", async () => {
  assert.equal((await loadScenario(filesWith(SCENARIO_FILE), "002")).title, "Demo");
});

test("a scenario the game has switched off gives nothing, and is no problem", async () => {
  assert.equal(await loadScenario(filesWith("return nil"), "002"), null);
});

test("a scenario the game does not have is a problem", async () => {
  await assert.rejects(
    loadScenario(async () => null, "002"),
    /no scenario 002/,
  );
});
