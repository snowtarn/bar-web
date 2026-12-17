import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderInterface } from "../../../renderer/ts/scene/dist/index.js";
import { demoBytes } from "../../../tests/fixtures/player/replay-files.mjs";
import { aboutSections } from "../../ui/about-model.mjs";
import {
  engineReplayInfo,
  engineSnapshot,
  pageDownloads,
  textureFormats,
} from "./about-snapshot.mjs";

const entry = (name, transferSize, decodedBodySize = transferSize) => ({
  name,
  transferSize,
  decodedBodySize,
});

test("the page's downloads by kind, and the files the cache gave", () => {
  const d = pageDownloads([
    entry("https://x/recording/abc/header.bin.br", 4000),
    entry("https://x/content/pool/ab/cd.gz", 0, 9000), // from the cache
    entry("https://x/content/sha256/ef", 2000),
    entry("https://x/pages/player/watch/watch.mjs", 300),
  ]);
  assert.deepEqual(d.bytes, { recording: 4000, assets: 2000, page: 300 });
  assert.equal(d.cached, 1);
  assert.equal(d.files, 4);
});

test("texture formats: what the device takes, and what is drawn", () => {
  const phone = { textures: 120, formats: ["astc-4x4", "astc-8x8"] };
  assert.equal(
    textureFormats({ bc: false, astc: true, etc2: true }, phone, "half"),
    "takes ASTC, ETC2; drawing the phone set's astc-4x4, astc-8x8 (120 textures, half size)",
  );
  assert.equal(
    textureFormats({ bc: true, astc: false, etc2: false }, null, "half"),
    "takes BC; drawing the game's BC textures",
  );
  assert.equal(
    textureFormats({ bc: false, astc: false, etc2: false }, null, "half"),
    "takes none compressed; drawing the game's textures, decoded",
  );
});

const script =
  "[GAME]\n{\n\tmapname=Isidis crack 1.1;\n\tgametype=Beyond All Reason test-32071-e1cbffe;\n}\n";

const env = {
  navigator: { userAgent: "test browser", hardwareConcurrency: 8 },
  screen: { width: 1440, height: 900 },
  innerWidth: 1440,
  innerHeight: 900,
  devicePixelRatio: 2,
  performance: {},
  crossOriginIsolated: true,
};

const viewer = {
  caps: { bc: true },
  pixelRatio: 2,
  canvasWidth: 2880,
  canvasHeight: 1800,
  gpuMemory: null,
};

function snapshotWith(replay) {
  const renderer = { choice: { renderer: "webgpu" }, setting: "auto", adapter: "test adapter" };
  return engineSnapshot({ viewer, renderer, replay: () => replay, lastFrame: () => 11_960 }, env)();
}

const titles = (snapshot) => aboutSections(snapshot).map((s) => s.title);

test("the replay's id, map and versions come from its file", () => {
  const info = engineReplayInfo(demoBytes({ version: "2026.09.03", script, payloads: [] }));
  assert.equal(info.map, "Isidis crack 1.1");
  assert.equal(info.engine, "2026.09.03");
  assert.equal(info.game, "Beyond All Reason test-32071-e1cbffe");
});

test("no replay file, no replay information", () => {
  assert.equal(engineReplayInfo(null), null);
  assert.deepEqual(titles(snapshotWith(null)), ["Renderer", "Device"]);
});

test("the snapshot has the renderer, the device and the replay with its length", () => {
  const snapshot = snapshotWith({ id: "cbb8", map: "Isidis crack 1.1", engine: "2026.09.03" });
  assert.deepEqual(titles(snapshot), ["Renderer", "Device", "Replay"]);
  assert.equal(snapshot.replay.lastFrame, 11_960);
  assert.equal(snapshot.replay.interfaceVersion, RenderInterface.LAYOUT_VERSION);
  assert.equal(snapshot.renderer.adapter, "test adapter");
});
