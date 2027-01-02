// A small recording of a whole game for the browser's tests: the conformance suite's frame (a real
// map, its units, its players under invented names) going on for some seconds, with the players'
// metal and energy rising. Its models are in no store, as those of a game nobody published.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  FrameSlotHeader,
  Header,
  TeamStateHeader,
  TeamStateRecord,
} from "../../../renderer/ts/scene/dist/interface.js";
import { layoutOf, REGION_FIELDS } from "../../../renderer/ts/stream/src/block/block-layout.ts";
import { FIRST, files7, game } from "../../../tools/replay/src/testing/format7-game.ts";

const FIXTURES = new URL("../../fixtures/conformance/", import.meta.url);
const TEAM_STATES = REGION_FIELDS.indexOf(Header.teamStatesOffset);
const CHUNK_FRAMES = 30;
const PER_SECOND = 30;

const fixture = (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(name, FIXTURES))));
const wordsAt = (bytes: Uint8Array, at: number, count: number) =>
  new Uint32Array(bytes.buffer, bytes.byteOffset + at, count).slice();

/** The newest frame's unit records. */
function unitsOf(block: Uint8Array): Uint32Array {
  const layout = layoutOf(block);
  const slots = Array.from({ length: layout.slotCount }, (_, k) => {
    const at = layout.slotOffset + k * layout.slotBytes;
    return { at, header: wordsAt(block, at, FrameSlotHeader.bytes / 4) };
  });
  const word = (slot: (typeof slots)[0], field: number) => slot.header[field / 4] as number;
  const newest = slots.reduce((a, b) =>
    word(b, FrameSlotHeader.frame) > word(a, FrameSlotHeader.frame) ? b : a,
  );
  const at = newest.at + word(newest, FrameSlotHeader.recordsOffset);
  const count = word(newest, FrameSlotHeader.unitCount);
  return wordsAt(block, at, (count * layout.unitRecordBytes) / 4);
}

/** The teams' states with `more` metal and energy than the block's. */
function teamStates(block: Uint8Array, more: number): Uint32Array {
  const at = layoutOf(block).regions[TEAM_STATES] as number;
  const head = wordsAt(block, at, TeamStateHeader.bytes / 4);
  const count = head[TeamStateHeader.count / 4] as number;
  const words = wordsAt(block, at, (TeamStateHeader.bytes + count * TeamStateRecord.bytes) / 4);
  const values = new Float32Array(words.buffer);
  for (let team = 0; team < count; team++) {
    const record = TeamStateHeader.bytes + team * TeamStateRecord.bytes;
    for (const field of [TeamStateRecord.metal, TeamStateRecord.energy])
      values[(record + field) / 4] = (values[(record + field) / 4] as number) + more;
  }
  return words;
}

function statsOf(frames: number) {
  const bins = Math.ceil(frames / PER_SECOND);
  const series = (value: number) => Array.from({ length: bins }, (_, k) => value * k);
  const last = FIRST + frames - 1;
  return {
    format: "bar-replay-stats",
    version: 1,
    frames: { first: FIRST, last, perSecond: PER_SECOND },
    binFrames: PER_SECOND,
    teams: [
      { team: 0, allyTeam: 0, name: "Player0" },
      { team: 1, allyTeam: 1, name: "Player1" },
    ],
    unitsAlive: [series(3), series(2)],
    damageTaken: [series(10), series(20)],
    events: [{ frame: FIRST + 60, kind: "tier2", allyTeam: 0, team: 0 }],
    chat: [{ frame: FIRST + 30, from: "Player0", to: "all", text: "<b>good luck</b>" }],
  };
}

/** Player 0's camera, which goes across the map. */
const camerasOf = (frames: number) => ({
  format: "bar-replay-cameras",
  version: 1,
  players: [{ player: 0, name: "Player0", team: 0 }],
  samples: {
    0: [
      [FIRST, 1000, 1000, 2000, 157, 94],
      [FIRST + frames - 1, 3000, 2500, 2000, 157, 94],
    ],
  },
});

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** The recording's files by their names, as a website would keep them. */
export function smallGame(seconds = 8): Map<string, Uint8Array> {
  const frames = seconds * PER_SECOND;
  const block = fixture("cbb8.block.gz");
  const units = unitsOf(block);
  const unitCount = units.length / (layoutOf(block).unitRecordBytes / 4);
  const { index, files } = files7(
    game(frames, (t) => ({
      regions: t % 10 === 0 ? [{ region: TEAM_STATES, words: teamStates(block, t) }] : [],
    })).map((frame) => ({ ...frame, units, unitCount })),
    { chunkFrames: CHUNK_FRAMES, block },
  );
  files.set("manifest.json", json(index));
  files.set("stats.json", json(statsOf(frames)));
  files.set("cameras.json", json(camerasOf(frames)));
  files.set("minimap.br", fixture("cbb8.minimap.gz"));
  return files;
}
