import assert from "node:assert/strict";
import { test } from "node:test";
import { afterResume, packGroupsFor, planWithPacks } from "./start-packs.mjs";

const file = (md5) => ({ path: `pool/${md5}`, md5 });
const pack = (name, ...md5s) => ({
  sha256: name,
  size: 10,
  packed: 4,
  members: md5s.map((md5, i) => [md5, i, 1]),
});
const LIST = {
  code: [pack("code", "script")],
  models: [pack("models", "tank")],
  legion: [pack("legion", "legtank")],
  rest: [pack("rest", "readme")],
  others: [pack("others", "raptor")],
};
const PLAN = {
  ahead: [file("script"), file("readme"), file("unlisted")],
  background: [file("tank"), file("legtank"), file("raptor")],
};
const SKIRMISH = { faction: "Armada", ais: [{ ai: "SimpleAI", faction: "Cortex" }] };

const planFor = (setup, stored = [], list = LIST) =>
  planWithPacks(list, PLAN, new Set(stored), packGroupsFor(setup));
const packsOf = (entries) => entries.map((e) => e.bundle.sha256);
const filesOf = (entries) => entries.map((e) => e.md5);

test("a skirmish starts with the files such a game opens, and fetches the rest once it runs", () => {
  const plan = planFor(SKIRMISH);
  assert.deepEqual(packsOf(plan.bundles), ["code"]);
  assert.deepEqual(packsOf(plan.background), ["models"]);
  assert.deepEqual(packsOf(plan.later), ["rest"]);
});

test("after a snapshot the packs of the code are named apart, and nothing is fetched ahead", () => {
  const stored = new Set(["pool/unlisted"]);
  const plan = afterResume(planFor(SKIRMISH, [...stored]), stored);
  assert.deepEqual(packsOf(plan.code), ["code"]);
  assert.deepEqual(packsOf(plan.background), ["models"]);
  assert.deepEqual(filesOf(plan.ahead), ["unlisted"]);
  assert.deepEqual(plan.bundles, []);
});

test("Legion's models come with a skirmish that has Legion", () => {
  const plan = planFor({ ...SKIRMISH, faction: "Legion" });
  assert.deepEqual(packsOf(plan.background), ["models", "legion"]);
});

test("the engine starts without the files that come later, but with one that no pack has", () => {
  assert.deepEqual(filesOf(planFor(SKIRMISH).ahead), ["script", "unlisted"]);
});

test("a replay or a scenario fetches every pack, the code ahead", () => {
  for (const setup of [{ replay: {} }, { ...SKIRMISH, scenario: {} }]) {
    const plan = planFor(setup);
    assert.deepEqual(packsOf(plan.bundles), ["code", "rest"]);
    assert.deepEqual(packsOf(plan.background), ["models", "legion", "others"]);
    assert.deepEqual(plan.later, []);
  }
});

test("a pack whose files are all stored is not fetched, and stored files are there at the start", () => {
  const plan = planFor(SKIRMISH, ["pool/tank", "pool/readme"]);
  assert.deepEqual(packsOf(plan.background), []);
  assert.deepEqual(plan.later, []);
  assert.deepEqual(filesOf(plan.ahead), ["script", "readme", "unlisted"]);
});

test("a pack is stored by its unpacked size and downloaded by its packed one", () => {
  const [entry] = planFor(SKIRMISH).bundles;
  assert.deepEqual([entry.path, entry.size, entry.packed], ["packs/code.pack.br", 10, 4]);
});

const SLIM = "ab".repeat(16); // the tank as the engine keeps it
const slim = { md5: SLIM, crc32: 1, size: 2 };
const none = { packs: [], files: {} };
const WITH_ENGINE_MODELS = {
  ...LIST,
  engineModels: { models: { packs: [pack("slim", SLIM)], files: { tank: slim } }, legion: none },
};

test("a skirmish starts with the engine's own models, and the whole ones come once it runs", () => {
  const plan = planFor(SKIRMISH, [], WITH_ENGINE_MODELS);
  assert.deepEqual(packsOf(plan.bundles), ["code", "slim"]);
  assert.deepEqual(plan.background, []);
  assert.deepEqual(packsOf(plan.later), ["models", "rest"]);
  assert.deepEqual(filesOf(plan.ahead), ["script", "unlisted", SLIM]);
  assert.deepEqual(plan.engineModels, { tank: slim });
});

test("a pack with a model that has none for the engine comes while it loads", () => {
  const plan = planFor({ ...SKIRMISH, faction: "Legion" }, [], WITH_ENGINE_MODELS);
  assert.deepEqual(packsOf(plan.background), ["legion"]);
});

test("a replay keeps the whole models", () => {
  const plan = planFor({ replay: {} }, [], WITH_ENGINE_MODELS);
  assert.equal(plan.engineModels, undefined);
  assert.deepEqual(packsOf(plan.background), ["models", "legion", "others"]);
});
