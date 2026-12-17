import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCandidates, withCandidates, withCandidatesOn } from "./candidates.mjs";

const plain = () => ({
  effects: { skyLight: false, haze: false },
  tileAnisotropy: 1,
  modelAnisotropy: 4,
  blobShadows: false,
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
  assert.deepEqual(parseCandidates("none,haze,skyLight+blobShadows"), [
    [],
    ["haze"],
    ["skyLight", "blobShadows"],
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

test("the viewer has the candidates on for the work and its quality back after it", async () => {
  const viewer = fakeViewer();
  const seen = await withCandidatesOn(viewer, ["skyLight"], async () => viewer.quality);
  assert.equal(seen.effects.skyLight, true);
  assert.deepEqual(viewer.quality, plain());
});
