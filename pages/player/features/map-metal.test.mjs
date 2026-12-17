import assert from "node:assert/strict";
import { test } from "node:test";
import { createMapMetal } from "./map-metal.mjs";

const smf = { metalMap: new Uint8Array(4), width: 4, height: 4 };

test("the metal map comes with the map's own numbers", async () => {
  const metal = createMapMetal();
  metal.provide(smf, new TextEncoder().encode("maxMetal = 0.69, extractorRadius = 90.0,"));
  const given = await metal.promise;
  assert.deepEqual([given.size.width, given.maxMetal, given.extractorRadius], [2, 0.69, 90]);
});

test("without a mapinfo.lua there is nothing to go by", async () => {
  const metal = createMapMetal();
  metal.provide(smf, null);
  assert.equal(await metal.promise, null);
});
