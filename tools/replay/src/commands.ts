// The replay tool's commands, each in its own module, loaded only when it runs.
import type { Commands } from "./common/command-line.ts";

export const COMMANDS: Commands = {
  fetch: {
    summary: "one replay from BAR's replay service, with its game version and map",
    load: () => import("./fetch/cli/fetch.ts"),
  },
  process: {
    summary: "one replay to its stream: fetched, recorded and encoded into a folder or a bucket",
    load: () => import("./process/cli/process.ts"),
  },
  publish: {
    summary: "one replay to a published folder: every step below, resumable",
    load: () => import("./pipeline/cli/publish.ts"),
  },
  record: {
    summary: "the engine plays a replay with the recorder on: the raw recording",
    load: () => import("./record/cli/record.ts"),
  },
  encode: {
    summary: "a raw recording as the player reads it (docs/recorded-stream-7.md)",
    load: () => import("./encode/cli/write.ts"),
  },
  pack: {
    summary: "an encoded recording as one file, or that file's SHA-256",
    load: () => import("./package/cli/pack.ts"),
  },
  unpack: {
    summary: "a recording made elsewhere, checked and unpacked (docs/pipeline.md)",
    load: () => import("./package/cli/unpack.ts"),
  },
  assets: {
    summary: "the files a recording needs (assets.json), the map's files by hash",
    load: () => import("./encode/cli/asset-set.ts"),
  },
  stats: {
    summary: "a replay's statistics, chat and players' cameras (stats.json, cameras.json)",
    load: () => import("./stats/cli/stats.ts"),
  },
  textures: {
    summary: "a recording's phone texture set (ASTC and ETC2, phone-textures.json)",
    load: () => import("./textures/cli/build.ts"),
  },
  "add-textures": {
    summary: "the phone texture set added to a published replay",
    load: () => import("./textures/cli/add.ts"),
  },
  key: {
    summary: "a replay's published key and its folder",
    load: () => import("./publish/cli/key.ts"),
  },
  thumbnail: {
    summary: "a recording's thumbnail: the minimap with the start positions",
    load: () => import("./publish/cli/thumbnail.ts"),
  },
  assemble: {
    summary: "a staged recording put in place in an out root (publish.json)",
    load: () => import("./publish/cli/assemble.ts"),
  },
  cursors: {
    summary: "the players' cursors and clicks added to a published replay",
    load: () => import("./publish/cli/cursors.ts"),
  },
  "add-previews": {
    summary: "the texture previews of published recordings made where missing",
    load: () => import("./publish/cli/add-previews.ts"),
  },
  index: {
    summary: "an out root's replay index and lists",
    load: () => import("./index/cli/write.ts"),
  },
  "raw-header": {
    summary: "a raw recording's header as JSON",
    load: () => import("./encode/cli/raw-header.ts"),
  },
  dump: {
    summary: "the engine's block at frames of a raw recording, as the viewer captures it",
    load: () => import("./encode/cli/dump.ts"),
  },
  "benchmark-make": {
    summary: "a benchmark replay: BAR's benchmark battle, recorded by the native engine",
    load: () => import("./bench/cli/make.ts"),
  },
  benchmark: {
    summary: "the simulation's speed on a benchmark replay, with the spread over several runs",
    load: () => import("./bench/cli/play.ts"),
  },
  packs: {
    summary: "a game version's files in packs, those a skirmish opens first",
    load: () => import("./packs/cli/packs.ts"),
  },
  expect: {
    summary: "what a run of a replay must reproduce, as JSON for the replay page",
    load: () => import("./record/cli/expect.ts"),
  },
  verify: {
    summary: "a run's checksums against those in its replay (and a reference run's)",
    load: () => import("./record/cli/verify.ts"),
  },
};
