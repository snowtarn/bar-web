import assert from "node:assert/strict";
import { test } from "node:test";
import { demoBlob, gameType, skirmishScript, skirmishSetup } from "./skirmish.mjs";

const REPLAY_SCRIPT = `[game]
{
gametype=Beyond All Reason test-32071-e1cbffe;
mapname=Isidis crack 1.1;
startpostype=2;
}`;

test("the setup is the replay's game and map", () => {
  assert.deepEqual(skirmishSetup(REPLAY_SCRIPT), {
    game: "Beyond All Reason test-32071-e1cbffe",
    map: "Isidis crack 1.1",
  });
});

test("a script without a game is refused", () => {
  assert.throws(() => gameType("[game]\n{\nmapname=x;\n}"), /no gametype/);
});

test("the start script hosts a 1v1 of the player against SimpleAI with no countdown", () => {
  const script = skirmishScript({ game: "G", map: "M" });
  for (const line of [
    "gametype=G;",
    "mapname=M;",
    "shortname=SimpleAI;",
    "side=Armada;",
    "side=Cortex;",
    "ishost=1;",
    "GameStartDelay=0;",
    "startpostype=2;",
  ])
    assert.ok(script.includes(line), line);
  assert.equal(script.match(/\[team\d\]/g)?.length, 2);
});

test("the replay is found among the mounts by its engine path", () => {
  const replay = new Blob(["r"]);
  const mounts = {
    "/content": [
      { name: "pool/a.gz", data: new Blob() },
      { name: "demos/r.sdfz", data: replay },
    ],
  };
  assert.equal(demoBlob(mounts, "/content/demos/r.sdfz"), replay);
  assert.equal(demoBlob(mounts, "/content/demos/other.sdfz"), null);
});
