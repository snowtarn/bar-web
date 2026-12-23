// Made-up recordings for the tests (not real replays): a manifest, statistics
// and an asset list with only the fields the index reads.
import {
  FORMAT_NAME,
  INDEX_VERSION,
  type Index,
  manifestOf,
} from "../../../../renderer/ts/stream/src/format7/index-file.ts";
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

const file = (name: string, bytes: number) => ({
  file: name,
  bytes,
  unpacked: 4 * bytes,
  sha256: `hash-of-${name}`,
});

/** A recording's index: a world file of 100 bytes for every two chunks of 1,000. */
export function fakeIndex(game: FakeGame = {}): Index {
  const frames = (game.seconds ?? 600) * 30;
  const chunks = Math.ceil(frames / 240);
  const numbered = (folder: string, digits: number, i: number, bytes: number) =>
    file(`${folder}/${String(i).padStart(digits, "0")}.bin.br`, bytes);
  return {
    format: FORMAT_NAME,
    formatVersion: INDEX_VERSION,
    interfaceVersion: 13,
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
    encoding: "br",
    compressor: "brotli-9",
    allyTeams: 2,
    start: file("start.bin.br", 5000),
    heights: { full: file("heights.bin.br", 2000), coarse: file("heights-coarse.bin.br", 200) },
    assets: file("assets.json", 300),
    columns: [],
    worlds: Array.from({ length: Math.ceil(chunks / 2) }, (_, i) => numbered("worlds", 4, i, 100)),
    chunks: Array.from({ length: chunks }, (_, i) => ({
      ...numbered("chunks", 6, i, 1000),
      firstFrame: i * 240,
      frames: 240,
      world: Math.floor(i / 2),
    })),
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
  return {
    dir,
    manifest: manifestOf(fakeIndex(game)),
    stats: fakeStats(game),
    assets: fakeAssets(),
  };
}
