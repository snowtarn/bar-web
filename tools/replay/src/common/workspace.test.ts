import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "./testing.ts";
import { replayIdOf, resolveReplay } from "./workspace.ts";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const NAME = "2026-11-26_22-55-07-134_Isidis crack 1.1_2026.09.03.sdfz";

// A workspace where `replay fetch` kept replay ID.
function fetched(): string {
  const root = tempDir();
  mkdirSync(join(root, "cache", "bar-api"), { recursive: true });
  mkdirSync(join(root, "data", "replays"), { recursive: true });
  writeFileSync(
    join(root, "cache", "bar-api", `${ID}.json`),
    JSON.stringify({ id: ID, fileName: NAME }),
  );
  writeFileSync(join(root, "data", "replays", NAME), "");
  return root;
}

test("a replay id is found in a link, in lower case", () => {
  assert.equal(replayIdOf(`https://bar-rts.com/replays/${ID.toUpperCase()}`), ID);
  assert.equal(replayIdOf(ID), ID);
  assert.equal(replayIdOf("no id here"), null);
});

test("a replay file is played as it is", () => {
  const root = fetched();
  const file = join(root, "data", "replays", NAME);
  assert.equal(resolveReplay(file, root), file);
});

test("a replay id is found where replay fetch put it", () => {
  const root = fetched();
  assert.equal(resolveReplay(ID, root), join(root, "data", "replays", NAME));
});

test("an id that was never fetched is refused", () => {
  assert.throws(() => resolveReplay("0".repeat(32), fetched()), /has not been fetched/);
});

test("a fetched id whose file is gone is refused", () => {
  const root = fetched();
  rmSync(join(root, "data", "replays", NAME));
  assert.throws(() => resolveReplay(ID, root), /is missing/);
});
