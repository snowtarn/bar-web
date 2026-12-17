import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, duration, engineOffered, sidesOf, sourceHref } from "./addresses.mjs";

const HERE = "http://site/pages/landing/index.html";

test("lengths and ages read as people say them", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  assert.equal(duration(4288), "1:11:28");
  assert.equal(duration(398), "6:38");
  assert.equal(ago("2026-12-01T11:50:00Z", now), "10 min ago");
  assert.equal(ago("2026-12-01T09:00:00Z", now), "3 h ago");
  assert.equal(ago("2026-11-30T12:00:00Z", now), "yesterday");
  assert.equal(ago("2026-11-26T22:55:07Z", now), "5 days ago");
  assert.equal(ago("2026-09-01T00:00:00Z", now), "2026-09-01");
});

test("players by side, long sides shortened to their first names and a count", () => {
  assert.deepEqual(sidesOf([["a"], ["b"]]), [
    { names: ["a"], all: ["a"], more: 0 },
    { names: ["b"], all: ["b"], more: 0 },
  ]);
  const five = ["a", "b", "c", "d", "e"];
  assert.deepEqual(sidesOf([five]), [{ names: ["a", "b", "c"], all: five, more: 2 }]);
});

test("engine replays are offered only where the site names an engine build and an engine index", () => {
  const versions = [{ version: "2026.09.03", build: "https://data.example/engine/v/" }];
  const engine = { versions, index: "https://data.example/e.json" };
  assert.equal(engineOffered({ engine }), true);
  assert.equal(engineOffered({ engine: { ...engine, index: "" } }), false);
  assert.equal(engineOffered({ engine: { index: engine.index } }), false);
  assert.equal(engineOffered({ engine: { versions: [], index: engine.index } }), false);
  assert.equal(engineOffered({}), false);
  assert.equal(engineOffered(null), false);
});

test("the source link is the site's own https address, or none", () => {
  const source = "https://code.example/bar-web";
  assert.equal(sourceHref({ source }, HERE), source);
  assert.equal(sourceHref({}, HERE), null);
  assert.equal(sourceHref(undefined, HERE), null);
  for (const refused of ["javascript:alert(1)", "https://u:p@code.example/", "ftp://code.example/"])
    assert.equal(sourceHref({ source: refused }, HERE), null, refused);
});
