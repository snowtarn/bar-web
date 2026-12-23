// Writes a format 7 recording from the recorder's raw file, or from another recording of the game
// (game.ts): the index (manifest.json), the game's
// tables (start.bin), the map's heights, a file per chunk and the world files
// (docs/recorded-stream-7.md). The output depends only on the input and the options.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ManifestFile,
  MapHeights,
} from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { FORMAT_NAME } from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { SchemaWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  type ChunkEntry,
  INDEX_VERSION,
  type Index,
} from "../../../../../renderer/ts/stream/src/format7/index-file.ts";
import { sha256Hex } from "../../common/hash.ts";
import { suffixOf } from "../compress.ts";
import { CompressPool } from "../compress-pool.ts";
import { CHUNK_SECONDS_7 } from "../defaults.ts";
import type { GameFrame } from "../replay.ts";
import { encodingOf, type ReplayIdentity } from "../write.ts";
import { ChunkWriter } from "./chunk-writer.ts";
import { type Game, rawGame } from "./game.ts";
import { startFile } from "./start-columns.ts";

const FRAMES_PER_SECOND = 30;

const CHUNK_FRAMES = CHUNK_SECONDS_7 * FRAMES_PER_SECOND;

/** Chunks that share a world file: 64 seconds. */
const WORLD_CHUNKS = 64 / CHUNK_SECONDS_7;

export interface PackOptions {
  compressor: string; // compress.ts
  threads?: number; // files compressed at a time
}

export interface Write7Options extends PackOptions {
  stablePlayers?: boolean; // stable-players.ts
  follow?: boolean; // the raw file is still being recorded
}

const nameOf = (folder: string, index: number, digits: number) =>
  `${folder}/${String(index).padStart(digits, "0")}.bin`;

/** The recording's files after its start, each written once, as the frames come. */
class ChunkFiles {
  private readonly outDir: string;
  private readonly suffix: string;
  private readonly pool: CompressPool;
  private readonly writer: ChunkWriter;
  private readonly worlds: Promise<ManifestFile>[] = [];
  private readonly chunks: Promise<ChunkEntry>[] = [];
  private open: Omit<ChunkEntry, keyof ManifestFile> | null = null;

  constructor(
    outDir: string,
    { compressor, threads }: PackOptions,
    schema: SchemaWriter,
    game: Game,
  ) {
    this.outDir = outDir;
    this.suffix = suffixOf(encodingOf(compressor));
    this.pool = new CompressPool(compressor, threads);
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

  private async write(name: string, bytes: Uint8Array): Promise<ManifestFile> {
    return stored(this.outDir, `${name}${this.suffix}`, await this.pool.compress(bytes), bytes);
  }
}

function stored(dir: string, file: string, packed: Uint8Array, bytes: Uint8Array): ManifestFile {
  writeFileSync(join(dir, file), packed);
  return { file, bytes: packed.length, unpacked: bytes.length, sha256: sha256Hex(packed) };
}

async function writeStart(
  outDir: string,
  { block, writeHeights }: Game["start"],
  schema: SchemaWriter,
  compressor: string,
): Promise<{ start: ManifestFile; heights: MapHeights }> {
  const encoding = encodingOf(compressor);
  const file = startFile(block, schema);
  const bytes = await new CompressPool(compressor).compress(file);
  return {
    start: stored(outDir, `start.bin${suffixOf(encoding)}`, bytes, file),
    heights: await writeHeights(outDir, encoding),
  };
}

export async function writeGame(
  game: Game,
  outDir: string,
  o: PackOptions,
  replay: ReplayIdentity,
): Promise<Index> {
  for (const folder of ["worlds", "chunks"]) mkdirSync(join(outDir, folder), { recursive: true });
  const schema = new SchemaWriter();
  const start = await writeStart(outDir, game.start, schema, o.compressor);
  const files = new ChunkFiles(outDir, o, schema, game);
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
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(index)}\n`);
  return index;
}

export async function writeRecording7(
  rawPath: string,
  outDir: string,
  o: Write7Options,
  replay: ReplayIdentity,
): Promise<Index> {
  return writeGame(await rawGame(rawPath, o), outDir, o, replay);
}
