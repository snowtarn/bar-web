// Made-up recordings for the tests (not real replays): a manifest, statistics
// and an asset list with only the fields the index reads.
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import type { Index } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import type { AssetList, Recording, Stats } from "../index/entry.ts";

export interface FakeGame {
  id?: string;
  fileName?: string;
  map?: string;
  seconds?: number;
  allyTeams?: string[][]; // player names per ally team
  damagePerSecond?: number; // per ally team
  events?: Stats["events"];
}

const file = (name: string, bytes: number) => ({ file: name, bytes, sha256: `hash-of-${name}` });

export function fakeManifest(game: FakeGame = {}): Manifest {
  const frames = (game.seconds ?? 600) * 30;
  const chunks = Array.from({ length: Math.ceil(frames / 240) }, (_, i) => ({
    ...file(`chunks/${String(i).padStart(6, "0")}.bin.br`, 1000),
    firstFrame: i * 240,
    frames: 240,
    tracks: { view: file(`chunks/${i}.view.bin.br`, 10) },
  }));
  return {
    format: "bar-recorded-stream",
    formatVersion: 4,
    interfaceVersion: 8,
    replay: {
      id: game.id ?? "0123456789abcdef0123456789abcdef",
      fileName: game.fileName ?? "2026-11-26_22-55-07-134_Made Up Map_2026.09.03.sdfz",
      sha256: "made-up",
      engineVersion: "2026.09.03",
      gameVersion: "Beyond All Reason test-1-made-up",
      map: game.map ?? "Made Up Map",
    },
    frames: { first: 0, last: frames - 1, count: frames, perSecond: 30 },
    chunkFrames: 240,
    segmentFrames: 30,
    tier: "full",
    quantisation: {} as Manifest["quantisation"],
    encoding: "br",
    compressor: "brotli-9",
    allyTeams: 2,
    tracks: ["view"],
    header: file("header.bin.br", 5000),
    assets: file("assets.json", 300),
    chunks,
  };
}

/** The same game in format 7: a world file of 100 bytes for every two chunks of 1,000. */
export function fakeIndex(game: FakeGame = {}): Index {
  const { chunks, header, tier, tracks, segmentFrames, quantisation, ...same } = fakeManifest(game);
  return {
    ...same,
    formatVersion: 7,
    interfaceVersion: 13,
    start: file("start.bin.br", header.bytes),
    heights: { full: file("heights.bin.br", 2000), coarse: file("heights-coarse.bin.br", 200) },
    columns: [],
    worlds: Array.from({ length: Math.ceil(chunks.length / 2) }, (_, i) =>
      file(`worlds/${String(i).padStart(4, "0")}.bin.br`, 100),
    ),
    chunks: chunks.map(({ tracks: _, ...c }, i) => ({ ...c, world: Math.floor(i / 2) })),
  };
}

export function fakeStats(game: FakeGame = {}): Stats {
  const allies = game.allyTeams ?? [["alice"], ["bob"]];
  const seconds = game.seconds ?? 600;
  const teams = allies.flatMap((names, allyTeam) => names.map((name) => ({ allyTeam, name })));
  return {
    frames: { first: 0, last: seconds * 30 - 1, perSecond: 30 },
    binFrames: 30,
    teams: teams.map((t, team) => ({ team, ...t })),
    unitsAlive: teams.map(() => new Array(seconds).fill(10)),
    damageTaken: allies.map(() => new Array(seconds).fill(game.damagePerSecond ?? 50)),
    events: game.events ?? [],
    chat: [],
  };
}

export const fakeAssets = (): AssetList => ({
  map: "maps/made_up.smf",
  files: [
    { path: "maps/made_up.smf", url: "sha256/aa/aa.gz", bytes: 70_000, group: "map" },
    { path: "objects3d/a.s3o", url: "pool/bb/b.gz", bytes: 900, group: "models" },
  ],
});

export function fakeRecording(game: FakeGame = {}, dir = "recordings/r/2026.09.03/k/"): Recording {
  return { dir, manifest: fakeManifest(game), stats: fakeStats(game), assets: fakeAssets() };
}
