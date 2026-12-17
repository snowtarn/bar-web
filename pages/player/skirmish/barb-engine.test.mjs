import assert from "node:assert/strict";
import { test } from "node:test";
import { barbListed, barbManifestOf, gameEngine } from "./barb-engine.mjs";

const barbEngine = {
  version: "2026.09.03",
  manifest: "e/manifest.json",
  barb: { manifest: "b/manifest.json" },
};
const plainEngine = { version: "2026.09.03", manifest: "e/manifest.json" };
const withBarb = { engine: { index: "i", versions: [barbEngine] } };
const withoutBarb = { engine: { index: "i", versions: [plainEngine] } };

test("the address names the engine with BARb first, then the site", () => {
  assert.equal(barbManifestOf("x.json", withBarb, barbEngine), "x.json");
  assert.equal(barbManifestOf(null, withBarb, barbEngine), "b/manifest.json");
});

test("a site that names its engine without BARb has none: nothing is asked for", () => {
  assert.equal(barbManifestOf(null, withoutBarb, plainEngine), null);
});

test("without a site configuration the development server's file is asked for", () => {
  assert.equal(barbManifestOf(null, {}, null), "/manifest-barb.json");
});

test("a site that names its engine lists its BARb build: nothing is asked of the engine", () => {
  assert.equal(barbListed(null, withBarb), true);
  assert.equal(barbListed(null, withoutBarb), true);
});

test("an address naming the manifest, or a development server, must be asked", () => {
  assert.equal(barbListed("x.json", withBarb), false);
  assert.equal(barbListed(null, {}), false);
});

const engines = { barbManifest: "b/manifest.json", manifest: "e/manifest.json" };

test("a game runs the engine with BARb wherever there is one, BARb asked for or not", () => {
  assert.equal(gameEngine({ ...engines, barb: true, withBarb: false }), "b/manifest.json");
  assert.equal(gameEngine({ ...engines, barb: true, withBarb: true }), "b/manifest.json");
});

test("without the engine with BARb a game without BARb runs the plain one, BARb's is refused", () => {
  assert.equal(gameEngine({ ...engines, barb: false, withBarb: false }), "e/manifest.json");
  assert.throws(
    () => gameEngine({ ...engines, barb: false, withBarb: true }),
    /no engine with BARb/,
  );
});
