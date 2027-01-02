import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { partsOff } from "./parts.mjs";
import { PARTS } from "./protocol.mjs";

test("parts are switched off by name, and all of them by one", () => {
  assert.deepEqual(partsOff(["minimap", "players", "nothing"]), ["players", "minimap"]);
  assert.deepEqual(partsOff(["all"]), PARTS);
});

test("the page's styles know every part", () => {
  const css = readFileSync(new URL("./embed.css", import.meta.url), "utf8");
  for (const part of PARTS) assert.ok(css.includes(`[data-off~="${part}"]`), part);
});
