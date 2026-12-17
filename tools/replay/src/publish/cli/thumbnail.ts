// replay thumbnail <recording dir> --smf <map.smf> --out <thumbnail.png>
// The thumbnail of a replay (thumbnail.ts): the map's minimap with the teams'
// first units' positions, read from the first frames of the recording.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { decodeBc1, readSmf } from "../../../../../renderer/ts/assets/src/index.ts";
import {
  FrameCopy,
  InterfaceReader,
} from "../../../../../renderer/ts/scene/src/reader/interface-reader.ts";
import { UNIT_RECORD_WORDS, UnitWord } from "../../../../../renderer/ts/scene/src/reader/layout.ts";
import { ExitError } from "../../common/exit-error.ts";
import { streamFrames } from "../../stats/sources.ts";
import { drawThumbnail, type StartPosition } from "../thumbnail.ts";

const FRAMES_LOOKED_AT = 90;
const MINIMAP_WIDTH = 256;
const ELMOS_PER_SQUARE = 8;

interface FirstUnit {
  id: number;
  x: number;
  z: number;
}

/** Each team's lowest unit id in the frame (its commander at the start), added to `first`. */
function addFirstUnits(copy: FrameCopy, first: Map<number, FirstUnit>) {
  for (let i = 0; i < copy.unitCount; i++) {
    const at = i * UNIT_RECORD_WORDS;
    const id = copy.words[at + UnitWord.id] as number;
    const team = ((copy.words[at + UnitWord.defTeamFlags] as number) >>> 16) & 0xff;
    const have = first.get(team);
    if (have && have.id <= id) continue;
    const x = copy.floats[at + UnitWord.x] as number;
    const z = copy.floats[at + UnitWord.z] as number;
    first.set(team, { id, x, z });
  }
}

async function startPositions(dir: string): Promise<StartPosition[]> {
  const first = new Map<number, FirstUnit>();
  let reader: InterfaceReader | undefined;
  let copy: FrameCopy | undefined;
  let n = 0;
  for await (const { block } of streamFrames(dir)) {
    reader ??= new InterfaceReader(block, 0);
    copy ??= new FrameCopy(reader.capacity);
    reader.readLatest(copy);
    addFirstUnits(copy, first);
    if (++n === FRAMES_LOOKED_AT) break;
  }
  const teams = reader?.readTeams() ?? [];
  return [...first.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([team, p]) => {
      const info = teams.find((t) => t.id === team);
      if (!info?.present || info.gaia) return [];
      const colour = info.colour.map((c) => Math.round(c * 255)) as [number, number, number];
      return [{ x: p.x, z: p.z, colour }];
    });
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { smf: { type: "string" }, out: { type: "string" } },
  });
  const [dir] = positionals;
  if (!dir || !values.smf || !values.out)
    throw new ExitError(
      "usage: replay thumbnail <recording dir> --smf <map.smf> --out <thumbnail.png>",
    );

  const smf = readSmf(new Uint8Array(readFileSync(values.smf)));
  const level = smf.minimap.find((l) => l.width === MINIMAP_WIDTH);
  if (!level) throw new Error(`${values.smf}: no minimap level ${MINIMAP_WIDTH} pixels wide`);
  const decoded = decodeBc1(level);
  const minimap = { width: decoded.width, height: decoded.height, data: decoded.data };
  const starts = await startPositions(dir);
  const size = (squares: number) => squares * ELMOS_PER_SQUARE;
  writeFileSync(values.out, drawThumbnail(minimap, size(smf.width), size(smf.height), starts));
  console.log(JSON.stringify({ starts: starts.length }));
}
