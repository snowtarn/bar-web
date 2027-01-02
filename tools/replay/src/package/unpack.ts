// A recording that was made elsewhere, from its package (pages/player/data/recording-package.mjs)
// into a folder as the encoder writes it, each file checked before it is written (contents.ts). Its
// checksums are compared with those the game's players reported, as a run of our own is.
import { mkdirSync, writeFileSync } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExpectedRun } from "../../../../pages/player/data/demo.mjs";
import {
  CHECKSUMS,
  MAX_HEAD_BYTES,
  type PackagedFile,
  readHead,
} from "../../../../pages/player/data/recording-package.mjs";
import { parseChecksums } from "../../../../pages/player/replay/sync-check.mjs";
import type { Index } from "../../../../renderer/ts/stream/src/format7/index-file.ts";
import { DESYNC_CODE, ExitError } from "../common/exit-error.ts";
import type { ReplayIdentity } from "../encode/identity.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { againstDemo, expectedOf } from "../record/checksums.ts";
import {
  checkBytes,
  checkChecksumLines,
  checkLength,
  checkManifest,
  checkPaths,
  expect,
  MANIFEST,
  namedFiles,
  Unfit,
} from "./contents.ts";

const MAX_FILE_BYTES = 64 * 2 ** 20;

class Package {
  private readonly handle: FileHandle;
  readonly files: Map<string, PackagedFile>;

  private constructor(handle: FileHandle, files: PackagedFile[]) {
    this.handle = handle;
    this.files = new Map(files.map((f) => [f.path, f]));
  }

  static async open(handle: FileHandle): Promise<Package> {
    const { size } = await handle.stat();
    const head = await readAt(handle, 0, Math.min(size, MAX_HEAD_BYTES));
    const files = readHead(head);
    const last = files.at(-1);
    expect(last !== undefined && last.at + last.size === size, "its size");
    expect(
      files.every((f) => f.size <= MAX_FILE_BYTES),
      "a file that is too large",
    );
    return new Package(handle, files);
  }

  read(path: string): Promise<Uint8Array> {
    const file = this.files.get(path);
    expect(file !== undefined, `no ${path}`);
    return readAt(this.handle, file.at, file.size);
  }
}

async function readAt(handle: FileHandle, at: number, size: number): Promise<Uint8Array> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(size), 0, size, at);
  return buffer.subarray(0, bytesRead);
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function checksumsOf(p: Package, lastFrame: number): Promise<Map<number, number>> {
  const lines = text(await p.read(CHECKSUMS));
  checkChecksumLines(lines, lastFrame);
  return parseChecksums(lines);
}

async function writeFiles(p: Package, m: Index, dir: string): Promise<void> {
  for (const [path, file] of namedFiles(m)) {
    const bytes = await p.read(path);
    checkBytes(bytes, file);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(m)}\n`);
}

/** Whatever a stranger's file makes the reading stumble over, it is the file that is unfit. */
async function readable<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ExitError) throw error;
    throw new Unfit(`it cannot be read (${(error as Error).message})`);
  }
}

async function manifestOf(p: Package, identity: ReplayIdentity): Promise<Index> {
  const m = JSON.parse(text(await p.read(MANIFEST))) as Index;
  checkManifest(m, identity);
  checkPaths([...p.files.keys()], m);
  return m;
}

/** Fails unless the checksums are those that the players of the replay reported. */
function verify(checksums: Map<number, number>, expected: ExpectedRun, lastFrame: number): void {
  const verdict = againstDemo(checksums, expected, lastFrame);
  for (const line of verdict.lines) process.stderr.write(`${line}\n`);
  if (!verdict.ok) throw new ExitError("the replay's checksums do not match", DESYNC_CODE);
}

/** The package `file`, a recording of the replay file `replay`, into the folder `dir`. What is
 * small is checked first: a wrong package has none of its large files unpacked. */
export async function unpack(file: string, replay: string, dir: string): Promise<void> {
  const identity = replayIdentity(replay);
  const expected = expectedOf(replay);
  await using handle = await open(file, "r");
  await readable(async () => {
    const p = await Package.open(handle);
    const m = await manifestOf(p, identity);
    checkLength(m, expected.lastFrame);
    verify(await checksumsOf(p, m.frames.last), expected, m.frames.last);
    await writeFiles(p, m, dir);
  });
}
