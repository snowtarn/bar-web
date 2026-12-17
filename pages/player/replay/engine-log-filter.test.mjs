import assert from "node:assert/strict";
import { test } from "node:test";
import { EngineLogFilter } from "./engine-log-filter.mjs";

const SOUND =
  '[t=00:00:13.848938][f=0000118] Warning: [LoadSoundFile] could not load sound "xplolrg3" from {Unit,Weapon}Def';

test("other lines pass unchanged", () => {
  const filter = new EngineLogFilter();
  assert.equal(
    filter.accept("[f=0000118] Error: something real"),
    "[f=0000118] Error: something real",
  );
  assert.equal(filter.soundWarnings, 0);
});

test("the sound warnings are replaced by one note and counted", () => {
  const filter = new EngineLogFilter();
  assert.match(filter.accept(SOUND), /resolved by the page/);
  assert.equal(filter.accept(SOUND), null);
  assert.equal(filter.accept(SOUND), null);
  assert.equal(filter.soundWarnings, 3);
});
