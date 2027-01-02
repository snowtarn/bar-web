// A part has what the player gives it and imports nothing of the player's inside (host.mjs).
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";

const HERE = import.meta.dirname;
const PAGES = resolve(HERE, "../..");

// The pages' common modules, and the events file's format.
const COMMON = ["ui/", "usage/", "player/data/replay-events.mjs"];

const importsOf = (file) =>
  [...readFileSync(file, "utf8").matchAll(/(?:from|import\() ?"(\.[^"]+)"/g)].map(([, path]) =>
    resolve(dirname(file), path),
  );

function foreign(file) {
  const own = `${relative(PAGES, dirname(file))}/`;
  return importsOf(file)
    .map((path) => relative(PAGES, path))
    .filter((path) => ![own, ...COMMON].some((allowed) => path.startsWith(allowed)));
}

test("no part imports anything of the player's inside", () => {
  const files = globSync("*/*.mjs", { cwd: HERE }).map((file) => resolve(HERE, file));
  assert.ok(files.length > 0);
  for (const file of files) assert.deepEqual(foreign(file), [], file);
});
