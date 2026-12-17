import assert from "node:assert/strict";
import { test } from "node:test";
import { START } from "./camera-fog-model.mjs";
import { cameraFogChoices } from "./camera-fog-wiring.mjs";

// A page's ctx with only what the resume hook uses, recording what it set.
function fakeCtx(state = START) {
  const set = [];
  return {
    set,
    cameraFog: { state },
    setView: (allyTeam) => set.push(["fog", allyTeam]),
    followCamera: (player) => set.push(["follow", player]),
  };
}

test("no fog and a free camera are not kept", () => {
  assert.equal(cameraFogChoices(fakeCtx()).capture(), null);
});

test("a fog and a followed player are kept and given back", () => {
  const kept = cameraFogChoices(fakeCtx({ fog: 1, follow: 9 })).capture();
  const ctx = fakeCtx();
  cameraFogChoices(ctx).restore(kept);
  assert.deepEqual(ctx.set, [
    ["fog", 1],
    ["follow", 9],
  ]);
});

test("a kept place with nonsense in it changes nothing", () => {
  const ctx = fakeCtx();
  cameraFogChoices(ctx).restore({ fog: "x", follow: -3 });
  assert.deepEqual(ctx.set, []);
});
