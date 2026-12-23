// A format 6 recording as the game a format 7 one is written from, as the player's own decoder
// gives it. What the format never had stays unknown: the wind, which units are stunned or cloaked,
// the weapons' damage and which explosions every player sees (docs/recorded-stream-7.md).
import {
  BlockWriter,
  type TableChange,
} from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import {
  type DecodedFrame,
  StreamDecoder,
} from "../../../../renderer/ts/stream/src/decode/decoder.ts";
import {
  type Packet,
  unpackFrame,
} from "../../../../renderer/ts/stream/src/decode/frame-packet.ts";
import type { Source } from "../../../../renderer/ts/stream/src/fetch/source.ts";
import { baseHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import type { Manifest, MapHeights } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import type { TerrainBase } from "../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import { type Game, type GameStart, startingWith } from "../encode/format7/game.ts";
import { initialFeatures } from "../encode/recording.ts";
import type { GameFrame } from "../encode/replay.ts";
import { NamesOnSight } from "./names.ts";
import { NewWrites } from "./new-writes.ts";

const FROM_VERSION = 6;
const TRACKS = ["view", "details", "sound"] as const;

/** Fails for a recording that lacks something a format 7 one has. */
export function checkComplete(m: Manifest): MapHeights {
  if (m.formatVersion !== FROM_VERSION)
    throw new Error(`a recording of format ${m.formatVersion}, not ${FROM_VERSION}`);
  if (m.tier !== "full") throw new Error(`a recording of the tier ${m.tier}, not full`);
  const missing = TRACKS.filter((t) => !m.tracks.includes(t));
  if (missing.length > 0) throw new Error(`a recording without its ${missing.join(", ")}`);
  if (!m.heights) throw new Error("a recording without height files");
  return m.heights;
}

/** The decoder with every track, over the map's full heights. */
async function openWhole(
  source: Source,
): Promise<{ decoder: StreamDecoder; heights: Uint32Array }> {
  const decoder = await StreamDecoder.open(source);
  const { first } = decoder.manifest.frames;
  await decoder.loadFullHeights();
  const swap = await decoder.swapHeights(first);
  if (!swap) throw new Error("the full heights are missing");
  for (const track of TRACKS) await decoder.addTrack(track, first);
  return { decoder, heights: swap.heights };
}

const ownWords = <S extends { words: Uint32Array }>(s: S): S => ({ ...s, words: s.words.slice() });

/** What the packet's frame holds, copied: the writer keeps some of it over the whole game. */
function ownFrame({ frame: f }: Packet) {
  return {
    frame: f.frame,
    unitCount: f.unitCount,
    units: f.units.slice(),
    pieces: f.pieces.map(({ id, records }) => ({ id, records: records.slice() })),
    projectiles: f.projectiles.map(ownWords),
    events: f.events.slice(),
    features: f.features.map(ownWords),
    regions: f.regions.map(ownWords),
  };
}

function gameFrame({ view, details, terrain }: DecodedFrame, packet: Packet) {
  if (!view || !details) throw new Error("a frame without its view or details");
  return { ...ownFrame(packet), view, details, terrain: terrain?.patches ?? [] };
}

/** The frames; the tables' changes are added to `tableChanges` as they are due. */
async function* framesOf(
  decoder: StreamDecoder,
  names: NamesOnSight,
  tableChanges: TableChange[],
): AsyncGenerator<GameFrame> {
  const [shots, features] = [new NewWrites(), new NewWrites()];
  for (let next = await decoder.next(); next; next = await decoder.next()) {
    const packet = unpackFrame(next.packet);
    const frame = gameFrame(next, packet);
    tableChanges.push(...packet.tables.map((t) => ({ ...t, bytes: t.bytes.slice() })));
    decoder.pool.give(next.packet);
    yield {
      ...frame,
      projectiles: shots.of(frame.projectiles),
      features: features.of(frame.features),
      defNames: names.of(frame.units),
    };
  }
  names.finish();
}

/** Writes what the frame has of the start file's and the features at the start into the block. */
function publishFirst(writer: BlockWriter, first: GameFrame): void {
  writer.publish({ ...first, pieces: [], projectileHeader: [0, 0, 0], featureHeader: null });
}

export async function streamGame(source: Source): Promise<Game> {
  const files = checkComplete(await source.manifest());
  const { decoder, heights } = await openWhole(source);
  const { manifest } = decoder;
  const { base, blockBytes, defNames } = decoder.opened();
  const tableChanges: TableChange[] = [];
  const frames = framesOf(decoder, new NamesOnSight(defNames), tableChanges);
  const first = await frames.next();
  if (first.done) throw new Error("a recording without frames");
  const writer = new BlockWriter(base, blockBytes);
  publishFirst(writer, first.value);
  const start: GameStart = {
    interfaceVersion: manifest.interfaceVersion,
    block: writer.u8,
    features: initialFeatures({ layout: writer.layout, words: writer.u32 }),
    heights: { ...(baseHeights(base) as TerrainBase), heights },
    maxUnits: writer.layout.maxUnits,
    allyTeams: manifest.allyTeams,
    windKnown: false,
    writeHeights: async () => files, // the map's, which its recordings share
  };
  return { start, tableChanges, frames: startingWith(first.value, frames) };
}
