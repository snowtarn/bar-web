import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { RECORDING_7_VERSION, RECORDING_VERSION } from "./recording.ts";
import { recordingFingerprint, recordingSources } from "./recording-sources.ts";

const REPO = join(import.meta.dirname, "../../../..");

// The recording sources' fingerprint as of the recording's version, by the stored format. When one
// changes: if a recording's stream changes, raise its version (recording.ts); either way, record both.
const RECORDED = [
  {
    format: 6,
    version: 1,
    fingerprint: "047862abc25bd77473a9601c8d89e18e05e46505ec347c2c557083c91221aaa4",
  },
  {
    format: 7,
    version: 1,
    fingerprint: "ee8889bbd71346883bc95c32876a98abe04c4080c1accff124433f3d089bb932",
  },
] as const;

const VERSIONS = { 6: RECORDING_VERSION, 7: RECORDING_7_VERSION };

for (const { format, version, fingerprint } of RECORDED)
  test(`a change to the exporter, the recorder or the encoder comes with a decision about the version of format ${format}'s recordings`, () => {
    const now = recordingFingerprint(REPO, format);
    const advice =
      `a recording source of format ${format} changed: raise its version in recording.ts if a recording's ` +
      `stream changes, and record version ${VERSIONS[format]} with fingerprint ${now} in recording.test.ts`;
    assert.equal(now, fingerprint, advice);
    assert.equal(VERSIONS[format], version, advice);
  });

test("the recording's sources take in the patch series, the exporter, the recorder and the encoder", () => {
  const sources = recordingSources(REPO);
  for (const file of [
    "engine/versions/2026.09.03/recoil.patch",
    "engine/versions/2026.09.03/upstream.txt",
    "engine/RecoilModule.cmake",
    "engine/recoil/render-interface/RenderInterfaceExporter.cpp",
    "engine/render-interface/RenderInterfaceFeed.cpp",
    "engine/recorder/RecorderSink.cpp",
    "scripts/build-wasm.sh",
    "tools/replay/src/encode/write.ts",
    "tools/replay/src/record/run-engine.ts",
    "renderer/ts/stream/src/format/unit-coder.ts",
  ])
    assert.ok(sources.includes(file), file);
});

test("the recording's sources leave out tests", () => {
  assert.ok(!recordingSources(REPO).some((f) => f.endsWith(".test.ts")));
});
