// Writes a recording from the recorder's raw file (game.ts): the index (manifest.json), the game's
// tables (start.bin), the map's heights, a file per chunk and the world files
// (docs/recorded-stream-7.md). The output depends only on the input and the options.
import type {
  ColumnFile,
  MapHeights,
} from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { SchemaWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  type ChunkEntry,
  FORMAT_NAME,
  INDEX_VERSION,
  type Index,
} from "../../../../../renderer/ts/stream/src/format7/index-file.ts";
import { CompressPool } from "../compress-pool.ts";
import { CHUNK_SECONDS } from "../defaults.ts";
import { encodingOf, suffixOf } from "../encodings.ts";
import { writeHeightFiles } from "../height-files.ts";
import type { ReplayIdentity } from "../identity.ts";
import type { Output } from "../output.ts";
import type { GameFrame } from "../replay.ts";
import { ChunkWriter } from "./chunk-writer.ts";
import { type Game, rawGame } from "./game.ts";
import { startFile } from "./start-columns.ts";

const FRAMES_PER_SECOND = 30;

const CHUNK_FRAMES = CHUNK_SECONDS * FRAMES_PER_SECOND;

/** Chunks that share a world file: 64 seconds. */
const WORLD_CHUNKS = 64 / CHUNK_SECONDS;

interface PackOptions {
  compressor: string; // compress.ts
  threads?: number; // files compressed at a time
}

export interface WriteOptions extends PackOptions {
  stablePlayers?: boolean; // stable-players.ts
}

const nameOf = (folder: string, index: number, digits: number) =>
  `${folder}/${String(index).padStart(digits, "0")}.bin`;

/** The recording's files after its start, each written once, as the frames come. */
class ChunkFiles {
  private readonly out: Output;
  private readonly suffix: string;
  private readonly pool: CompressPool;
  private readonly writer: ChunkWriter;
  private readonly worlds: Promise<ColumnFile>[] = [];
  private readonly chunks: Promise<ChunkEntry>[] = [];
  private open: Omit<ChunkEntry, keyof ColumnFile> | null = null;

  constructor(out: Output, { compressor, threads }: PackOptions, schema: SchemaWriter, game: Game) {
    this.out = out;
    this.suffix = suffixOf(encodingOf(compressor));
    this.pool = new CompressPool(out.compressorNamed(compressor), threads);
    this.writer = new ChunkWriter(schema, { ...game.start, tableChanges: game.tableChanges });
  }

  async add(f: GameFrame): Promise<void> {
    this.open ??= this.start(f.frame);
    this.writer.add(f);
    if (++this.open.frames === CHUNK_FRAMES) this.endChunk();
    await this.pool.drained(); // at most a few files wait to be compressed
  }

  /** Ends the open chunk: the recording's last may be short. */
  async finish(): Promise<Pick<Index, "worlds" | "chunks">> {
    this.endChunk();
    return { worlds: await Promise.all(this.worlds), chunks: await Promise.all(this.chunks) };
  }

  private start(firstFrame: number) {
    if (this.chunks.length % WORLD_CHUNKS === 0)
      this.worlds.push(
        this.write(nameOf("worlds", this.worlds.length, 4), this.writer.startWorld(firstFrame)),
      );
    return { firstFrame, frames: 0, world: this.worlds.length - 1 };
  }

  private endChunk(): void {
    if (!this.open) return;
    const chunk = this.open;
    this.open = null;
    const file = this.write(nameOf("chunks", this.chunks.length, 6), this.writer.finish());
    this.chunks.push(file.then((f) => ({ ...f, ...chunk })));
  }

  private async write(name: string, bytes: Uint8Array): Promise<ColumnFile> {
    return stored(this.out, `${name}${this.suffix}`, await this.pool.compress(bytes), bytes);
  }
}

async function stored(
  out: Output,
  file: string,
  packed: Uint8Array,
  bytes: Uint8Array,
): Promise<ColumnFile> {
  out.write(file, packed);
  const sha256 = await out.sha256(packed);
  return { file, bytes: packed.length, unpacked: bytes.length, sha256 };
}

async function writeStart(
  out: Output,
  { block, heightFiles }: Game["start"],
  schema: SchemaWriter,
  compressor: string,
): Promise<{ start: ColumnFile; heights: MapHeights }> {
  const encoding = encodingOf(compressor);
  const file = startFile(block, schema);
  const bytes = await out.compressorNamed(compressor).compress(file);
  return {
    start: await stored(out, `start.bin${suffixOf(encoding)}`, bytes, file),
    heights: await writeHeightFiles(out, heightFiles, encoding),
  };
}

async function writeGame(
  game: Game,
  out: Output,
  o: PackOptions,
  replay: ReplayIdentity,
): Promise<Index> {
  const schema = new SchemaWriter();
  const start = await writeStart(out, game.start, schema, o.compressor);
  const files = new ChunkFiles(out, o, schema, game);
  const frames = { first: 0, last: 0, count: 0, perSecond: FRAMES_PER_SECOND };
  for await (const f of game.frames) {
    await files.add(f);
    if (frames.count++ === 0) frames.first = f.frame;
    frames.last = f.frame;
  }
  const written = await files.finish();
  const index: Index = {
    format: FORMAT_NAME,
    formatVersion: INDEX_VERSION,
    interfaceVersion: game.start.interfaceVersion,
    replay,
    frames,
    chunkFrames: CHUNK_FRAMES,
    encoding: encodingOf(o.compressor),
    compressor: o.compressor,
    allyTeams: game.start.allyTeams,
    ...start,
    columns: schema.columns,
    ...written,
  };
  out.write("manifest.json", new TextEncoder().encode(`${JSON.stringify(index)}\n`));
  return index;
}

export async function writeRecording(
  raw: AsyncIterable<Uint8Array>, // the raw file, decompressed
  out: Output,
  o: WriteOptions,
  replay: ReplayIdentity,
): Promise<Index> {
  return writeGame(await rawGame(raw, o), out, o, replay);
}
