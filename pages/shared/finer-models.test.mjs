import assert from "node:assert/strict";
import { test } from "node:test";
import { finerModelsAt, modelCreditsAt } from "./finer-models.mjs";

test("a site has its finer models where site.json says, else at its own address", () => {
  const elsewhere = { finerModels: "https://data.example/finer-models/" };
  assert.equal(finerModelsAt(elsewhere), "https://data.example/finer-models/");
  assert.equal(finerModelsAt({}), "/finer-models/");
  assert.equal(modelCreditsAt({}), "/finer-models/model-sets/credits.txt");
});
