// A browser drops a whole rule for one selector it does not know. Firefox 115 to 120 run the pages
// and have no :has(), so a rule with it holds nothing for browsers without it.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";

const PAGES = new URL("../", import.meta.url);

const selectorLists = (css) =>
  [...css.replace(/\/\*.*?\*\//gs, "").matchAll(/([^{};]+)\{/g)].map(([, list]) => list.trim());

const COMMA = /,(?![^()]*\))/; // between selectors, not inside :is() and the like

function mixesHas(list) {
  const selectors = list.split(COMMA);
  const having = selectors.filter((s) => s.includes(":has("));
  return having.length > 0 && having.length < selectors.length;
}

const mixedIn = (css) => selectorLists(css).filter(mixesHas);

test("a selector with :has() beside one without it is found", () => {
  assert.deepEqual(mixedIn("a { b: c } .x:empty, p:has(.y) { display: none }"), [
    ".x:empty, p:has(.y)",
  ]);
  assert.deepEqual(mixedIn(".x:empty { b: c } p:has(.y) { b: c }"), []);
});

test("no rule of the pages is lost where :has() is unknown", () => {
  const files = globSync("**/*.css", { cwd: PAGES, exclude: (f) => f === "node_modules" });
  assert.ok(files.length > 5);
  for (const file of files)
    assert.deepEqual(mixedIn(readFileSync(new URL(file, PAGES), "utf8")), [], file);
});
