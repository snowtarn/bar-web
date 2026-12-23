// The code browsers run uses no library function that the oldest browsers the site supports
// (Chrome 110, Safari 16, Firefox 115; docs/site.md) lack. The bundler lowers syntax only.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const TOO_NEW = [
  /\b(Map|Object)\.groupBy\(/,
  /\bURL\.(parse|canParse)\(/,
  /\bPromise\.(withResolvers|try)\(/,
  /\bAbortSignal\.any\(/,
  /\bArray\.fromAsync\(/,
  /\bRegExp\.escape\(/,
  /\bUint8Array\.from(Base64|Hex)\(/,
  /\.(symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/,
  /\.(values|keys|entries)\(\)\.(map|filter|take|drop|toArray|some|every|find|reduce)\(/,
];

const REPO = resolve(import.meta.dirname, "../..");
const SOURCES = [
  "pages/{landing,not-found,player,shared,ui,usage}/**/*.mjs",
  "renderer/ts/{assets,scene,stream,webgl2,webgpu}/src/**/*.ts",
];

const tooNew = (code: string): string[] => TOO_NEW.filter((name) => name.test(code)).map(String);

function browserSources(): string[] {
  return globSync(SOURCES, { cwd: REPO }).filter((path) => !/\.test\.|node_modules/.test(path));
}

test("a function newer than the supported browsers is found", () => {
  assert.equal(tooNew("const g = Map.groupBy(items, key);").length, 1);
  assert.equal(tooNew("[...set.values()].map(f)").length, 0);
});

test("the browsers' code uses none", () => {
  const sources = browserSources();
  assert.ok(sources.length > 100, `only ${sources.length} sources found`);
  const found = sources.flatMap((path) =>
    tooNew(readFileSync(join(REPO, path), "utf8")).map((name) => `${path}: ${name}`),
  );
  assert.deepEqual(found, []);
});
