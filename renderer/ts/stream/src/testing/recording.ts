// A small recording for tests, made in memory: the renderer's committed
// fixture block as the base, two units moving 1 elmo a frame along x, view
// and details tracks, (optionally) events per frame, a sound track, a terrain
// track and the map's heights in height files.
import { readFileSync } from "node:fs";
import { LAYOUT_VERSION } from "../../../scene/dist/reader/layout.js";
import { layoutOf } from "../block/block-layout.ts";
import { MemorySource } from "../fetch/source.ts";
import { withoutHeights } from "../format/base-heights.ts";
import { encodeChunk, type SourceFrame, StreamState } from "../format/chunk.ts";
import { encodeHeader } from "../format/header.ts";
import {
  coarseGrid,
  encodeHeightGrid,
  fullGrid,
  heightsOf,
  type Quantised,
  quantise,
} from "../format/heights.ts";
import { FORMAT_NAME, FORMAT_VERSION, type Manifest } from "../format/manifest.ts";
import { LOSSLESS } from "../format/quantise.ts";
import { DetailsState, encodeDetailsChunk } from "../tracks/details-track.ts";
import { encodeSoundChunk } from "../tracks/sound-track.ts";
import { encodeTerrainChunk, type TerrainPatch, TerrainState } from "../tracks/terrain-track.ts";
import { encodeViewChunk, ViewState } from "../tracks/view-track.ts";

// The renderer's committed fixture (a block with 4 unit ids) as the base, without
// what a recording does not carry: the requests and the answers of the view and details.
export const FIXTURE = withoutAnswers(
  new Uint8Array(
    readFileSync(
      new URL("../../../../../tests/fixtures/render-interface/v13-block.bin", import.meta.url),
    ),
  ),
);
export const layout = layoutOf(FIXTURE);

function withoutAnswers(block: Uint8Array): Uint8Array {
  const l = layoutOf(block);
  const u32 = new Uint32Array(block.buffer, block.byteOffset);
  const status = l.view / 4;
  block.fill(0, l.viewRequest, l.viewRequest + 32);
  block.fill(0, l.detailsRequest, l.detailsRequest + 32);
  block.fill(0, l.details, l.details + 4096);
  u32[status] = 0;
  u32[status + 1] = -1 >>> 0;
  for (const part of [4, 6, 10]) {
    const at = (l.view + (u32[status + part] as number)) / 4;
    u32.set([0, -1 >>> 0, -1 >>> 0, 0], at);
  }
  return block;
}
const WORDS = { unit: 8, piece: 4, projectile: 16, event: 12, feature: 8 };
export const FIRST = 100;
const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;

function frame(n: number, x: number, events: Uint32Array): SourceFrame {
  const unit = (id: number) => [id, 12, bits(x + id), bits(10), bits(16), 0, 32767 << 16, -1 >>> 0];
  return {
    frame: n,
    unitCount: 2,
    units: Uint32Array.from([...unit(1), ...unit(3)]),
    pieces: [],
    projectileHeader: new Uint32Array(8),
    projectiles: [],
    events,
    featureHeader: null,
    features: [],
    regions: [],
  };
}

// Unit 3 is seen by ally team 1 from the recording's 3rd frame on; its health is 50 then 40.
const viewOf = (n: number) => ({
  frame: n,
  teams:
    n === FIRST + 2 ? [{ allyTeam: 1, flags: Uint32Array.of(3, 1), grid: null, radar: null }] : [],
});
const detailsOf = (n: number) => ({
  frame: n,
  units: n % 10 === 0 ? [{ id: 3, bytes: details(n === FIRST ? 50 : 40) }] : [],
  gone: [],
});

// A details record (from `status`): status Ok, definition 12, health.
function details(health: number): Uint8Array {
  const bytes = new Uint8Array(112);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 1, true);
  view.setUint16(4, 12, true);
  view.setFloat32(8, health, true);
  return bytes;
}

/** The events published with frame n (12 words each). */
type EventsOf = (n: number) => Uint32Array;
const NO_EVENTS: EventsOf = () => new Uint32Array(0);

/** The heightmap's rectangles rewritten in frame n. */
type TerrainOf = (n: number) => TerrainPatch[];

// The fixture's heightmap (3 x 2 vertices).
function fixtureHeights(): Float32Array {
  const { offset, width, height } = layout.heightmap;
  return new Float32Array(FIXTURE.slice(offset, offset + width * height * 4).buffer);
}

/** The fixture's heights quantised, as in its height files. */
export const QUANTISED = quantise(
  fixtureHeights(),
  layout.heightmap.width,
  layout.heightmap.height,
);

// The terrain track's base: the fixture's heights, or the height files' (`q`).
function terrainBase(q: Quantised | null) {
  const { width, height } = layout.heightmap;
  const heights = q ? heightsOf(q) : fixtureHeights();
  return { heights: new Uint32Array(heights.buffer), width, height };
}

// The map's height files and the manifest's entry naming them.
function addHeightFiles(files: Map<string, Uint8Array>, q: Quantised): Manifest["heights"] {
  files.set("heights.bin", encodeHeightGrid(fullGrid(q)));
  files.set("heights-coarse.bin", encodeHeightGrid(coarseGrid(q)));
  const file = (name: string) => ({ file: name, bytes: 1, sha256: "" });
  return { full: file("heights.bin"), coarse: file("heights-coarse.bin") };
}

// A recording of `count` frames from FIRST in chunks of `chunkFrames`, with view and details
// tracks, a sound track when `sounds` gives each frame's Sound events, and a terrain
// track when `terrain` gives each frame's rewritten rectangles; with `heightFiles`, the
// heights in height files (QUANTISED) instead of the header.
export function recording(
  count: number,
  chunkFrames: number,
  events = NO_EVENTS,
  sounds?: EventsOf,
  terrain?: TerrainOf,
  { heightFiles = false } = {},
): MemorySource {
  const files = new Map<string, Uint8Array>();
  const q = heightFiles ? QUANTISED : null;
  const state = new StreamState(new Map());
  const view = new ViewState(layout.maxUnits, 2);
  const unitDetails = new DetailsState();
  const options = { quantisation: LOSSLESS, words: WORDS };
  const ground = new TerrainState(terrainBase(q), false);
  const chunks = [];
  for (let at = 0; at < count; at += chunkFrames) {
    const n = Math.min(chunkFrames, count - at);
    const numbers = Array.from({ length: n }, (_, i) => FIRST + at + i);
    files.set(
      `${at}.bin`,
      encodeChunk(
        numbers.map((f) => frame(f, f - FIRST, events(f))),
        state,
        options,
      ),
    );
    files.set(`${at}.view`, encodeViewChunk(view, FIRST + at, n, numbers.map(viewOf)));
    files.set(
      `${at}.details`,
      encodeDetailsChunk(unitDetails, FIRST + at, n, numbers.map(detailsOf)),
    );
    if (sounds)
      files.set(
        `${at}.sound`,
        encodeSoundChunk(
          FIRST + at,
          n,
          numbers.map((f) => ({ frame: f, events: sounds(f) })),
        ),
      );
    const terrainFile =
      terrain &&
      encodeTerrainChunk(
        ground,
        FIRST + at,
        n,
        numbers.map((f) => ({ frame: f, patches: terrain(f) })),
        false,
      );
    if (terrainFile) files.set(`${at}.terrain`, terrainFile);
    for (const f of numbers) {
      view.apply(viewOf(f));
      unitDetails.apply(detailsOf(f));
    }
    const file = (name: string) => ({ file: name, bytes: 1, sha256: "" });
    chunks.push({
      ...file(`${at}.bin`),
      firstFrame: FIRST + at,
      frames: n,
      tracks: {
        view: file(`${at}.view`),
        details: file(`${at}.details`),
        ...(sounds ? { sound: file(`${at}.sound`) } : {}),
        ...(terrainFile ? { terrain: file(`${at}.terrain`) } : {}),
      },
    });
  }
  const names = new TextEncoder().encode("Pawn");
  files.set(
    "header.bin",
    encodeHeader({
      interfaceVersion: LAYOUT_VERSION,
      blockBytes: FIXTURE.length,
      base: q ? withoutHeights([{ offset: 0, bytes: FIXTURE }]) : [{ offset: 0, bytes: FIXTURE }],
      tableChanges: [],
      defNames: [{ def: 12, bytes: names }],
    }),
  );
  const manifest: Manifest = {
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    interfaceVersion: LAYOUT_VERSION,
    replay: { id: "", fileName: "", sha256: "", engineVersion: "", gameVersion: "", map: "" },
    frames: { first: FIRST, last: FIRST + count - 1, count, perSecond: 30 },
    chunkFrames,
    segmentFrames: 30,
    tier: "lossless",
    quantisation: LOSSLESS,
    encoding: "identity",
    compressor: "none",
    allyTeams: 2,
    tracks: [
      "view",
      "details",
      ...(sounds ? (["sound"] as const) : []),
      ...(terrain ? (["terrain"] as const) : []),
    ],
    header: { file: "header.bin", bytes: 1, sha256: "" },
    ...(q ? { heights: addHeightFiles(files, q) } : {}),
    chunks,
  };
  return new MemorySource(manifest, files, 64);
}
