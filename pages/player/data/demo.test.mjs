import assert from "node:assert/strict";
import { test } from "node:test";
import { demoBytes, keyframe, syncResponse } from "../../../tests/fixtures/player/replay-files.mjs";
import { expectedFromDemo, mapName } from "./demo.mjs";

const script =
  "[GAME]\n{\n\tmapname=Isidis crack 1.1;\n\tgametype=Beyond All Reason test-32071-e1cbffe;\n}\n";

test("the demo's checksums, last keyframe, map and engine version are read", () => {
  const bytes = demoBytes({
    script,
    payloads: [
      keyframe(30),
      syncResponse(64, 0, 0xdeadbeef),
      syncResponse(64, 1, 0xdeadbeef),
      new Uint8Array(0),
      keyframe(90),
    ],
  });
  assert.deepEqual(expectedFromDemo(bytes, "r.sdfz"), {
    replay: "r.sdfz",
    map: "Isidis crack 1.1",
    engineVersion: "2026.09.03",
    lastFrame: 90,
    demo: [
      [64, 0, 0xdeadbeef],
      [64, 1, 0xdeadbeef],
    ],
  });
});

test("the map name is taken from the start script, case-insensitively", () => {
  assert.equal(mapName("[GAME]\n{\n  MapName = Pinewood_Derby_V1 ;\n}"), "Pinewood_Derby_V1");
  assert.throws(() => mapName("[GAME]\n{\n}"), /no mapname/);
});
