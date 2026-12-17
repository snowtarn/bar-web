import assert from "node:assert/strict";
import { test } from "node:test";
import { lobbyEngines } from "./lobby-engines.mjs";

const HERE = "http://localhost:8080/pages/player/spectate/index.html";
const site = {
  engine: { index: "i", versions: [{ version: "2026.11.10" }, { version: "2026.09.03" }] },
};
const served =
  (body, status = 200) =>
  async () => ({ ok: status === 200, status, json: async () => body });

test("the site's engine versions, the default first", async () => {
  const withDefault = { engine: { ...site.engine, default: "2026.09.03" } };
  assert.deepEqual(await lobbyEngines(withDefault, HERE, served(null, 500)), [
    "2026.09.03",
    "2026.11.10",
  ]);
});

test("a version asked for comes first, one the site lacks is ignored", async () => {
  const withDefault = { engine: { ...site.engine, default: "2026.09.03" } };
  const fetchFn = served(null, 500);
  assert.deepEqual(await lobbyEngines(withDefault, HERE, fetchFn, "2026.11.10"), [
    "2026.11.10",
    "2026.09.03",
  ]);
  assert.deepEqual(await lobbyEngines(withDefault, HERE, fetchFn, "2025.01.01"), [
    "2026.09.03",
    "2026.11.10",
  ]);
});

test("without a default, the newest first", async () => {
  assert.deepEqual(await lobbyEngines(site, HERE, served(null, 500)), ["2026.11.10", "2026.09.03"]);
});

test("without a site configuration, the version the served engine names", async () => {
  assert.deepEqual(await lobbyEngines({}, HERE, served({ engineVersion: "2026.09.03" })), [
    "2026.09.03",
  ]);
});

test("without either there is no engine to play with", async () => {
  await assert.rejects(lobbyEngines({}, HERE, served(null, 404)), /no engine to play with/);
});
