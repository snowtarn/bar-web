// Whether what a package holds is a recording as the encoder writes one, of the replay it is said
// to be of. The package may come from anybody: nothing is taken over that the encoder does not
// write, so that no address, name or text of a stranger gets into a published folder that way.
import { brotliDecompressSync } from "node:zlib";
import { CHECKSUMS } from "../../../../pages/player/data/recording-package.mjs";
import type {
  ColumnFile,
  ManifestFile,
} from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { isKnownEncoding } from "../../../../renderer/ts/stream/src/format7/encodings.ts";
import { FORMAT_NAME, type Index } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { ExitError, UNFIT_CODE } from "../common/exit-error.ts";
import { sha256Hex } from "../common/hash.ts";
import { COARSE_HEIGHT_FILE, HEIGHT_FILE } from "../encode/height-files.ts";
import type { ReplayIdentity } from "../encode/identity.ts";
import { checkRecording } from "../publish/assemble.ts";
import { keyFor } from "../publish/key.ts";

/** The package is no recording that could be published. */
export class Unfit extends ExitError {
  constructor(what: string) {
    super(`not a recording of this replay: ${what}`, UNFIT_CODE);
  }
}

export const MANIFEST = "manifest.json";
const MAX_UNPACKED = 128 * 2 ** 20; // of one file
const MAX_ALLY_TEAMS = 255;
const MAX_COLUMNS = 1000;
const COLUMN = /^[a-zA-Z0-9.]{1,64}$/;

const FIELDS =
  "allyTeams chunkFrames chunks columns compressor encoding format formatVersion frames heights interfaceVersion replay start worlds";
const SHA256 = /^[0-9a-f]{64}$/;

export function expect(fits: boolean, what: string): asserts fits {
  if (!fits) throw new Unfit(what);
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
const fieldsOf = (value: object) => Object.keys(value).sort().join(" ");
const numbered = (folder: string, index: number, digits: number) =>
  `${folder}/${String(index).padStart(digits, "0")}.bin.br`;

function checkFile(f: ManifestFile, name: string, fields: string): void {
  expect(fieldsOf(f) === fields && f.file === name, `its entry for ${name}`);
  expect(isCount(f.bytes) && SHA256.test(f.sha256), `its entry for ${name}`);
}

const checkColumns = (f: ColumnFile, name: string, more = "") =>
  checkFile(f, name, `bytes file ${more}sha256 unpacked`.trim());

function checkChunks({ chunks, worlds, frames, chunkFrames }: Index): void {
  let next = frames.first;
  chunks.forEach((chunk, i) => {
    const { file, bytes, unpacked, sha256, ...place } = chunk;
    checkColumns({ file, bytes, unpacked, sha256 }, numbered("chunks", i, 6));
    expect(fieldsOf(place) === "firstFrame frames world", "a chunk's entry");
    expect(place.firstFrame === next && isCount(place.world), "a chunk's place");
    expect(place.world < worlds.length, "a chunk's world");
    expect(isCount(place.frames) && place.frames > 0, "a chunk's length");
    expect(place.frames === chunkFrames || i === chunks.length - 1, "a chunk's length");
    next += place.frames;
  });
  expect(next === frames.last + 1 && frames.count === next - frames.first, "its frames");
}

const isStep = (step: unknown) => step === undefined || Number.isFinite(step);
const isColumn = ({ name, encoding, step, ...more }: Index["columns"][number]) =>
  COLUMN.test(name) && isKnownEncoding(encoding) && isStep(step) && Object.keys(more).length === 0;

function checkColumnNames(columns: Index["columns"]): void {
  expect(Array.isArray(columns) && columns.length <= MAX_COLUMNS, "its columns");
  expect(columns.every(isColumn), "its columns");
}

/** The manifest says what the encoder would say of the replay `identity`. */
export function checkManifest(m: Index, identity: ReplayIdentity): void {
  expect(fieldsOf(m) === FIELDS && m.format === FORMAT_NAME, "its manifest's fields");
  const key = keyFor(identity);
  expect(JSON.stringify(m.replay) === JSON.stringify(identity), "its replay");
  expect(m.compressor === key.options.compressor && m.encoding === "br", "its compressor");
  checkRecording(key, m);
  expect(fieldsOf(m.frames) === "count first last perSecond", "its frames");
  expect(m.frames.perSecond === 30 && isCount(m.frames.first), "its frames");
  expect(m.chunkFrames === key.options.chunkSeconds * 30, "its chunks' length");
  expect(isCount(m.allyTeams) && m.allyTeams <= MAX_ALLY_TEAMS, "its sides");
  checkColumnNames(m.columns);
  checkColumns(m.start, "start.bin.br");
  expect(fieldsOf(m.heights) === "coarse full", "its heights");
  checkFile(m.heights.full, `${HEIGHT_FILE}.br`, "bytes file sha256");
  checkFile(m.heights.coarse, `${COARSE_HEIGHT_FILE}.br`, "bytes file sha256");
  m.worlds.forEach((world, i) => {
    checkColumns(world, numbered("worlds", i, 4));
  });
  checkChunks(m);
}

// The replay names its last frame now and then only, so a game may go on a little after it.
const MAX_LATER_FRAMES = 60 * 30;

/** The recording is no longer than its replay, whose last frame is `lastFrame`, and has no more
 * worlds than chunks: that bounds how many files there are to unpack. */
export function checkLength(m: Index, lastFrame: number): void {
  expect(m.frames.last <= lastFrame + MAX_LATER_FRAMES, "its length");
  expect(m.worlds.length <= m.chunks.length, "its worlds");
}

/** The files the manifest names, by their paths. */
export function namedFiles(m: Index): Map<string, ManifestFile & { unpacked?: number }> {
  const files = [m.start, m.heights.full, m.heights.coarse, ...m.worlds, ...m.chunks];
  return new Map(files.map((f) => [f.file, f]));
}

/** The package holds the files the manifest names, the manifest and the checksums, no others. */
export function checkPaths(paths: string[], m: Index): void {
  const wanted = [...namedFiles(m).keys(), MANIFEST, CHECKSUMS].sort();
  expect(JSON.stringify([...paths].sort()) === JSON.stringify(wanted), "its list of files");
}

function unpackedSize(bytes: Uint8Array, most: number): number {
  try {
    return brotliDecompressSync(bytes, { maxOutputLength: most }).length;
  } catch {
    throw new Unfit("a file that does not unpack");
  }
}

/** A file's bytes are those its entry names, and unpack to the size it says. */
export function checkBytes(bytes: Uint8Array, f: ManifestFile & { unpacked?: number }): void {
  expect(bytes.length === f.bytes && sha256Hex(bytes) === f.sha256, `${f.file}: other bytes`);
  const size = unpackedSize(bytes, Math.min((f.unpacked ?? MAX_UNPACKED) + 1, MAX_UNPACKED));
  expect(f.unpacked === undefined || size === f.unpacked, `${f.file}: another size`);
}

/** One line for each frame from the engine's first to the recording's last. */
export function checkChecksumLines(text: string, lastFrame: number): void {
  const lines = text.split("\n");
  expect(lines.pop() === "" && lines.length === lastFrame + 1, "its checksums");
  const isLine = (line: string, frame: number) =>
    line.length < 20 && /^\d+ [0-9a-f]{8}$/.test(line) && line.startsWith(`${frame} `);
  expect(lines.every(isLine), "its checksums");
}
