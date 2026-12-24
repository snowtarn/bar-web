import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCandidates, withCandidates, withCandidatesOn } from "./candidates.mjs";

const plain = () => ({
  effects: { skyLight: false, haze: false },
  tileAnisotropy: 1,
  modelAnisotropy: 4,
  shadows: "none",
  shadowMapSize: 2048,
});

function fakeViewer() {
  let quality = plain();
  return {
    get quality() {
      return structuredClone(quality);
    },
    setQuality(q) {
      quality = structuredClone(q);
    },
  };
}

test("parses candidates, '+' joining several and 'none' a baseline", () => {
  assert.deepEqual(parseCandidates("none,haze,skyLight+shadowShapes"), [
    [],
    ["haze"],
    ["skyLight", "shadowShapes"],
  ]);
  assert.deepEqual(parseCandidates(null), []);
});

test("refuses an unknown candidate", () => {
  assert.throws(() => parseCandidates("haze,bloom"), /no candidate named bloom/);
});

test("turns candidates on without changing the quality given", () => {
  const before = plain();
  const after = withCandidates(before, ["haze", "tileAniso16"]);
  assert.equal(after.effects.haze, true);
  assert.equal(after.tileAnisotropy, 16);
  assert.deepEqual(before, plain());
});

test("a shadow map's candidate sets its size too", () => {
  const { shadows, shadowMapSize } = withCandidates(plain(), ["shadowMap1024"]);
  assert.deepEqual({ shadows, shadowMapSize }, { shadows: "map", shadowMapSize: 1024 });
});

test("the viewer has the candidates on for the work and its quality back after it", async () => {
  const viewer = fakeViewer();
  const seen = await withCandidatesOn(viewer, ["skyLight"], async () => viewer.quality);
  assert.equal(seen.effects.skyLight, true);
  assert.deepEqual(viewer.quality, plain());
});

test("a look being tried out is named by its bits", () => {
  const [names] = parseCandidates("look5+haze");
  const quality = withCandidates({ effects: {} }, names);
  assert.equal(quality.look, 5);
  assert.equal(quality.effects.haze, true);
});

test("levels of detail are tried by how many pixels they may be off", () => {
  const [half, none] = parseCandidates("levels0.5,levels0");
  assert.equal(withCandidates({ look: 1 }, half).levelErrorPixels, 0.5);
  assert.equal(withCandidates({ look: 1 }, none).levelErrorPixels, 0);
});
