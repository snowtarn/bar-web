import assert from "node:assert/strict";
import { test } from "node:test";
import { demoBytes } from "../../../tests/fixtures/player/replay-files.mjs";
import { mapFileName, replayInfoOf } from "./replay-info.mjs";

const script =
  "[GAME]\n{\n\tmapname=Isidis crack 1.1;\n\tgametype=Beyond All Reason test-32071-e1cbffe;\n}\n";
const ID = "cbb8086b6cc2a20ac6cf46905768f95d";

function demoWithId(id) {
  const bytes = demoBytes({ script, payloads: [] });
  bytes.set(Buffer.from(id, "hex"), 280);
  return bytes;
}

test("the id, game version and map of a replay", () => {
  assert.deepEqual(replayInfoOf(demoWithId(ID)), {
    id: ID,
    gameVersion: "Beyond All Reason test-32071-e1cbffe",
    map: "Isidis crack 1.1",
    mapFile: "isidis_crack_1.1.sd7",
  });
});

test("a map's file name is its name in lower case, spaces and punctuation as underscores", () => {
  assert.equal(mapFileName("Supreme Isthmus v2.1"), "supreme_isthmus_v2.1.sd7");
  assert.equal(mapFileName("Devil's Postpiles 1.1.1"), "devil_s_postpiles_1.1.1.sd7");
});
