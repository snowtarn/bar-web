import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { brotliCompressSync } from "node:zlib";
import { packageParts } from "../../../../pages/player/data/recording-package.mjs";
import type { Index } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { DESYNC_CODE, ExitError, UNFIT_CODE } from "../common/exit-error.ts";
import { sha256Hex } from "../common/hash.ts";
import { tempDir, writeReplay } from "../common/testing.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { keyFor } from "../publish/key.ts";
import { packageHash, packageOf } from "./pack.ts";
import { unpack } from "./unpack.ts";

const CHECKSUMS = "0 0000000a\n1 0000000b\n2 0000000c\n";
const FRAMES = 2;
// What player 0 reported of frame 1 (b), and that it was the game's last frame.
const STREAM = [Buffer.from("2100010000000b000000", "hex"), Buffer.from("0101000000", "hex")];

interface Recording {
  manifest: Index;
  files: Map<string, Uint8Array>;
}

const text = (value: string) => new TextEncoder().encode(value);

// A recording of two frames, made up but for its form, of the replay file `replay`.
function recordingOf(replay: string): Recording {
  const identity = replayIdentity(replay);
  const { formatVersion, interfaceVersion, options } = keyFor(identity);
  const files = new Map<string, Uint8Array>();
  const plain = (file: string) => {
    const bytes = brotliCompressSync(text(file));
    files.set(file, bytes);
    return { file, bytes: bytes.length, sha256: sha256Hex(bytes) };
  };
  const columns = (file: string) => {
    const { bytes, sha256 } = plain(file);
    return { file, bytes, unpacked: file.length, sha256 };
  };
  const manifest = {
    format: "bar-recorded-stream",
    formatVersion,
    interfaceVersion,
    replay: identity,
    frames: { first: 0, last: FRAMES - 1, count: FRAMES, perSecond: 30 },
    chunkFrames: options.chunkSeconds * 30,
    encoding: "br",
    compressor: options.compressor,
    allyTeams: 2,
    start: columns("start.bin.br"),
    heights: { full: plain("heights.bin.br"), coarse: plain("heights-coarse.bin.br") },
    columns: [{ name: "game.units", encoding: "varint" }],
    worlds: [columns("worlds/0000.bin.br")],
    chunks: [{ ...columns("chunks/000000.bin.br"), firstFrame: 0, frames: FRAMES, world: 0 }],
  } as unknown as Index;
  return { manifest, files };
}

function write(dir: string, files: Map<string, Uint8Array>): void {
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
}

const withManifest = ({ manifest, files }: Recording) =>
  new Map([...files, ["manifest.json", text(`${JSON.stringify(manifest)}\n`)]]);

/** Unpacks the recording's package, after `change` was made to it, into the folder `dir`/stage. */
async function unpacked(
  change: (r: Recording) => void = () => {},
  dir = tempDir(),
): Promise<string> {
  const replay = writeReplay(dir, "game.sdfz", { stream: STREAM });
  const recording = recordingOf(replay);
  recording.files.set("checksums.txt", text(CHECKSUMS.slice(0, 22)));
  change(recording);
  const file = join(dir, "game.rec");
  writeFileSync(file, Buffer.concat(packageParts(withManifest(recording))));
  await unpack(file, replay, join(dir, "stage"));
  return join(dir, "stage");
}

const failsWith = (code: number) => (error: unknown) =>
  error instanceof ExitError && error.code === code;
const isUnfit = failsWith(UNFIT_CODE);

test("a package becomes the folder the encoder wrote, without the checksums", async () => {
  const dir = await unpacked();
  assert.deepEqual(readdirSync(dir).sort(), [
    "chunks",
    "heights-coarse.bin.br",
    "heights.bin.br",
    "manifest.json",
    "start.bin.br",
    "worlds",
  ]);
  assert.equal(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).allyTeams, 2);
});

test("a recording's package ends its checksums at its last frame", async () => {
  const dir = tempDir();
  const recording = recordingOf(writeReplay(dir));
  write(dir, withManifest(recording));
  const expected = new Map(withManifest(recording)).set(
    "checksums.txt",
    text("0 0000000a\n1 0000000b\n"),
  );
  const hash = packageHash(packageParts(expected));
  assert.equal(packageHash(await packageOf(dir, CHECKSUMS)), hash);
});

function lengthen({ manifest, files }: Recording, frames: number): void {
  const { chunkFrames, chunks } = manifest;
  const count = Math.ceil(frames / chunkFrames);
  const [first] = chunks as [Index["chunks"][number]];
  const more = (i: number) => ({
    ...first,
    file: `chunks/${String(i).padStart(6, "0")}.bin.br`,
    firstFrame: i * chunkFrames,
    frames: chunkFrames,
  });
  manifest.chunks = Array.from({ length: count }, (_, i) => more(i));
  for (const { file } of manifest.chunks) files.set(file, files.get(first.file) as Uint8Array);
  Object.assign(manifest.frames, { last: count * chunkFrames - 1, count: count * chunkFrames });
}

function world({ manifest, files }: Recording, index: number): Index["worlds"][number] {
  const [first] = manifest.worlds as [Index["worlds"][number]];
  const file = `worlds/${String(index).padStart(4, "0")}.bin.br`;
  files.set(file, files.get(first.file) as Uint8Array);
  return { ...first, file };
}

const CHANGES: [string, (r: Recording) => void][] = [
  ["of another replay", (r) => Object.assign(r.manifest.replay, { id: "f".repeat(32) })],
  ["with a field of its own", (r) => Object.assign(r.manifest, { assets: "https://a.example" })],
  ["with a file nobody named", (r) => r.files.set("publish.json", text("{}"))],
  ["with a path out of the folder", (r) => Object.assign(r.manifest.start, { file: "../a" })],
  ["without a file it names", (r) => r.files.delete("heights.bin.br")],
  ["with other bytes", (r) => r.files.set("start.bin.br", text("x".repeat(16)))],
  ["with a file of another size", (r) => Object.assign(r.manifest.start, { unpacked: 5 })],
  ["with frames left out", (r) => Object.assign(r.manifest.chunks[0] as object, { frames: 1 })],
  ["without checksums", (r) => r.files.delete("checksums.txt")],
  ["with a frame's checksum left out", (r) => r.files.set("checksums.txt", text("0 0000000a\n"))],
  [
    "with an unknown column",
    (r) => Object.assign(r.manifest, { columns: [{ name: "a", encoding: "zip" }] }),
  ],
];
for (const [name, change] of CHANGES)
  test(`a package ${name} is refused`, () => assert.rejects(unpacked(change), isUnfit));

test("the checksums are compared with the replay's before any file is unpacked", async () => {
  const dir = tempDir();
  const wrong = (r: Recording) => {
    r.files.set("checksums.txt", text("0 0000000a\n1 0000000c\n"));
    r.files.set("start.bin.br", text("no brotli"));
  };
  await assert.rejects(unpacked(wrong, dir), failsWith(DESYNC_CODE));
  assert.deepEqual(readdirSync(dir).sort(), ["game.rec", "game.sdfz"]);
});

test("a package has no more files than its replay's length allows", async () => {
  await assert.rejects(
    unpacked((r) => lengthen(r, 2000)),
    /its length/,
  );
  await assert.rejects(
    unpacked((r) => r.manifest.worlds.push(world(r, 1))),
    /its worlds/,
  );
});
