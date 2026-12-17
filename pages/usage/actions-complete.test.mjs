// Completeness: an action added to the interface without an event of the catalogue fails
// here. The pages' source is read for the events its controls and code name (data-event
// attributes, tagEvent, tagTracked, track); each must be in the catalogue, each catalogue
// event must be produced somewhere, and the items a setting or panel event names must be
// ones the catalogue lists. (The headless ui-actions test checks the controls themselves.)

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ACTIONS, EVENTS, fieldValue, MEASURED } from "./catalogue.mjs";

const PAGES = new URL("..", import.meta.url).pathname;
const NAME = '"([a-z_]+)"';

// Source files of the pages, not their tests.
function sources(dir = PAGES) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    const code = /\.(mjs|html)$/.test(entry.name) && !/\.test\.mjs$/.test(entry.name);
    return code ? [{ path, text: readFileSync(path, "utf8") }] : [];
  });
}

const matches = (text, pattern) => [...text.matchAll(pattern)];

// The events the interface's own code says: [name, file] for each.
const SAYINGS = [
  new RegExp(`\\btrack\\(\\s*${NAME}`, "g"),
  new RegExp(`\\btagEvent\\([\\s\\S]*?,\\s*${NAME}\\s*,\\s*\\{`, "g"),
  new RegExp(`\\btagTracked\\([\\s\\S]*?,\\s*${NAME},?\\s*\\)`, "g"),
  new RegExp(`\\btracked: ${NAME}`, "g"),
  /data-event="([a-z_]+)"/g,
];

function namedBy(files) {
  return files.flatMap(({ path, text }) =>
    SAYINGS.flatMap((pattern) => matches(text, pattern).map((m) => [m[1], path])),
  );
}

const pages = sources().filter(({ path }) => !path.includes("/usage/"));
const usage = sources(join(PAGES, "usage"));

test("the scan finds the interface's events (it has not gone blind)", () => {
  assert.ok(new Set(namedBy(pages).map(([name]) => name)).size >= 15);
});

test("every event the pages name is in the catalogue", () => {
  const unknown = namedBy(pages).filter(([name]) => !(name in EVENTS));
  assert.deepEqual(unknown, []);
});

test("every measured event and every action of the catalogue is produced somewhere", () => {
  const added = [/\badd\("([a-z_]+)"/g, /\bname: "([a-z_]+)"/g];
  const produced = new Set([
    ...namedBy(pages).map(([name]) => name),
    ...usage.flatMap(({ text }) => added.flatMap((p) => matches(text, p).map((m) => m[1]))),
  ]);
  const missing = [...Object.keys(MEASURED), ...Object.keys(ACTIONS)].filter(
    (name) => !produced.has(name),
  );
  assert.deepEqual(missing, []);
});

test("the item a setting or panel event names is one the catalogue lists", () => {
  const item = new RegExp(`${NAME}\\s*,\\s*\\{\\s*item: ${NAME}`, "g");
  const wrong = pages.flatMap(({ path, text }) =>
    matches(text, item)
      .filter(
        ([, name, value]) =>
          name in EVENTS && fieldValue(EVENTS[name].fields.item, value) === undefined,
      )
      .map(([, name, value]) => `${name} ${value} in ${path}`),
  );
  assert.deepEqual(wrong, []);
});
