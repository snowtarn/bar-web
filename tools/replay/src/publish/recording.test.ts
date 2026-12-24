import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { RECORDING_VERSION } from "./recording.ts";
import { recordingFingerprint, recordingSources } from "./recording-sources.ts";

const REPO = join(import.meta.dirname, "../../../..");

// The recording sources' fingerprint as of the recording's version. When one changes: if a
// recording's stream changes, raise its version (recording.ts); either way, record both.
const RECORDED = {
  version: 1,
  fingerprint: "d46995456f4a2c9af313f8eaac9fce311f2d484ebce46a78d654a9d4fb52354b",
};

test("a change to the exporter, the recorder or the encoder comes with a decision about the recordings' version", () => {
  const now = recordingFingerprint(REPO);
  const advice =
    "a recording source changed: raise RECORDING_VERSION in recording.ts if a recording's stream " +
    `changes, and record version ${RECORDING_VERSION} with fingerprint ${now} in recording.test.ts`;
  assert.equal(now, RECORDED.fingerprint, advice);
  assert.equal(RECORDING_VERSION, RECORDED.version, advice);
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
    "tools/replay/src/encode/format7/recording-writer.ts",
    "tools/replay/src/record/run-engine.ts",
    "renderer/ts/stream/src/format7/columns.ts",
  ])
    assert.ok(sources.includes(file), file);
});

test("the recording's sources leave out tests", () => {
  assert.ok(!recordingSources(REPO).some((f) => f.endsWith(".test.ts")));
});
