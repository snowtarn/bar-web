import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askedEngine,
  compareVersions,
  defaultEngine,
  engineBuild,
  engineOf,
  engineVersions,
  newestFirst,
} from "./site-engines.mjs";

const engine = (version) => ({ version, build: `https://d/engine/${version}/`, manifest: "/m" });
const site = {
  engine: { index: "https://d/i", versions: [engine("2026.11.10"), engine("2026.09.03")] },
};
const withDefault = { engine: { ...site.engine, default: "2026.09.03" } };

test("versions compare part by part as numbers", () => {
  assert.ok(compareVersions("2026.09.03", "2026.11.10") < 0);
  assert.ok(compareVersions("2026.10.2", "2026.10.10") < 0);
  assert.equal(compareVersions("2026.09.03", "2026.9.3"), 0);
});

test("newestFirst orders the newest first", () => {
  assert.deepEqual(newestFirst(["2026.09.03", "2026.11.10", "2026.10.2"]), [
    "2026.11.10",
    "2026.10.2",
    "2026.09.03",
  ]);
});

test("the site's versions, newest first", () => {
  assert.deepEqual(engineVersions(site), ["2026.11.10", "2026.09.03"]);
});

test("the default engine: the site's default, not the newest", () => {
  assert.equal(defaultEngine(withDefault).version, "2026.09.03");
});

test("without a default, or with one the site lacks, the newest is the default", () => {
  assert.equal(defaultEngine(site).version, "2026.11.10");
  const unknown = { engine: { ...site.engine, default: "2025.01.01" } };
  assert.equal(defaultEngine(unknown).version, "2026.11.10");
});

test("an engine by version, null when unsupported", () => {
  assert.equal(engineOf(site, "2026.09.03").version, "2026.09.03");
  assert.equal(engineOf(site, "2025.01.01"), null);
});

test("an asked engine: the one named, else the default", () => {
  assert.equal(askedEngine(withDefault, "2026.11.10").version, "2026.11.10");
  assert.equal(askedEngine(withDefault, null).version, "2026.09.03");
  assert.equal(askedEngine(withDefault, "2025.01.01"), null);
});

const LIGHT = { build: "https://d/engine/light/", manifest: "/light" };

test("every game but a player's on BAR's lobby runs the light engine, which has BARb linked", () => {
  const withLight = { ...engine("2026.09.03"), light: LIGHT };
  const light = { version: "2026.09.03", ...LIGHT, barb: LIGHT, light: true };
  assert.deepEqual(engineBuild(withLight), light);
  assert.deepEqual(engineBuild(withLight, { lobbyPlayer: true }), engine("2026.09.03"));
});

test("a version without a light engine runs its own everywhere", () => {
  const own = engine("2026.11.10");
  assert.equal(engineBuild(own), own);
  assert.equal(engineBuild(null), null);
});

test("a site without the engine has none", () => {
  assert.deepEqual(engineVersions({}), []);
  assert.equal(defaultEngine({}), null);
  assert.equal(askedEngine({}, null), null);
});
